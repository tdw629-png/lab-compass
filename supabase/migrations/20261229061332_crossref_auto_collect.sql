-- Crossref 자동 수집: 논문 인용 수와 철회·정정 공지. 기존 표와 함수는 바꾸지 않는다.
create extension if not exists pg_cron;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'collect_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'collect_cron_secret', 'Cron이 collect-crossref를 부를 때 쓰는 비밀값');
  end if;
  if not exists (select 1 from vault.secrets where name = 'collect_project_url') then
    perform vault.create_secret('https://fhlxrvdcauwvvumgcokp.supabase.co', 'collect_project_url', '수집 함수 주소');
  end if;
end $$;

-- 1. 표
create table public.crossref_metrics (
  doi text primary key check (doi = lower(doi) and doi ~ '^10\.\d{4,9}/\S+$'),
  linked boolean not null default false,             -- 연구실과 연결된 논문(먼저 수집)
  status text not null default 'pending' check (status in ('pending','found','not_found')),
  cited_by integer check (cited_by >= 0),
  title text,                                        -- Crossref에 등록된 제목(DOI가 잘못 연결됐는지 대조용)
  notices jsonb,                                     -- [{type, doi, date, source}]
  retracted boolean not null default false,
  checked_at timestamptz,                            -- 마지막으로 성공한 시각
  changed_at timestamptz,                            -- 값이 마지막으로 바뀐 시각
  last_try_at timestamptz,
  last_error text,
  fails integer not null default 0
);
create index crossref_metrics_next_idx on public.crossref_metrics (last_try_at nulls first, linked desc);

-- 인용 수가 달라진 달에만 한 줄씩 쌓는다.
create table public.crossref_history (
  doi text not null references public.crossref_metrics(doi) on delete cascade,
  month date not null check (extract(day from month) = 1),
  cited_by integer not null check (cited_by >= 0),
  primary key (doi, month)
);

create table public.collect_logs (
  id bigint generated always as identity primary key,
  mode text not null check (mode in ('hourly','retry','dois')),
  status text not null default 'running' check (status in ('running','success','partial','no_data','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  requested integer not null default 0,
  found integer not null default 0,
  not_found integer not null default 0,
  changed integer not null default 0,
  rejected integer not null default 0,
  failed integer not null default 0,
  api_calls integer not null default 0,
  error text,
  samples jsonb                                      -- 버린 값과 실패한 DOI 예시
);
create index collect_logs_started_idx on public.collect_logs (started_at desc);

create table public.collect_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 2. RLS. 방문자는 표를 직접 읽지 못하고 아래 lc_crossref* 함수로만 읽는다(기존 lc_api와 같은 방식).
alter table public.crossref_metrics enable row level security;
alter table public.crossref_history enable row level security;
alter table public.collect_logs enable row level security;
alter table public.collect_admins enable row level security;
revoke all on public.crossref_metrics, public.crossref_history, public.collect_logs, public.collect_admins from anon, authenticated;
grant select on public.collect_logs, public.collect_admins to authenticated;
grant all on public.crossref_metrics, public.crossref_history, public.collect_logs, public.collect_admins to service_role;

create function public.is_collect_admin() returns boolean
language sql stable security invoker set search_path = ''
as $$ select exists (select 1 from public.collect_admins where user_id = (select auth.uid())); $$;

create policy "본인 관리자 여부" on public.collect_admins for select to authenticated using (user_id = (select auth.uid()));
create policy "수집 로그는 관리자만" on public.collect_logs for select to authenticated using ((select public.is_collect_admin()));

-- 3. 수집 함수 전용(service_role)
create function public.collect_verify_secret(p_secret text) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select extensions.digest(decrypted_secret, 'sha256') = extensions.digest(p_secret, 'sha256')
        from vault.decrypted_secrets where name = 'collect_cron_secret'), false); $$;

-- 새로 들어온 논문의 DOI를 수집 대상에 더한다.
create function public.crossref_sync_targets() returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.crossref_metrics as m (doi, linked)
  select d, bool_or(l) from (
    select lower(p.doi) d, exists (select 1 from public.lab_items i where i.paper_id = p.paper_id) l from public.papers p where p.doi is not null
    union all
    select lower(r.doi), false from public.research_row_ids r where r.doi is not null
    union all
    select lower(r.doi), true from public.lab_items i join public.research_row_ids r on r.row_key = i.research_key where i.kind = 'paper' and r.doi is not null
  ) z where d ~ '^10\.\d{4,9}/\S+$' and d !~ '[,|]' and length(d) <= 250
  group by d
  on conflict (doi) do update set linked = excluded.linked where m.linked is distinct from excluded.linked;
  get diagnostics n = row_count;
  return n;
end $$;

-- 가장 오래전에 확인한 순서로 고른다. 동시에 두 번 실행돼도 같은 논문을 겹쳐 받지 않는다.
create function public.crossref_pick(p_n integer, p_mode text, p_dois text[] default null) returns setof text
language sql security definer set search_path = ''
as $$
  update public.crossref_metrics m set last_try_at = now()
  where m.doi in (
    select c.doi from public.crossref_metrics c
    where case p_mode when 'dois' then c.doi = any(p_dois) when 'retry' then c.last_error is not null
          else c.last_try_at is null or c.last_try_at < now() - interval '50 minutes' end
    order by c.last_try_at nulls first, c.linked desc, c.doi
    limit least(greatest(p_n, 1), 2000) for update skip locked)
  returning m.doi;
$$;

-- 결과 저장. 다시 받아도 중복되지 않고, 새로 채워지거나 달라진 건수를 돌려준다.
create function public.crossref_save(p_rows jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  with x as (
    select d, f, c, t, nullif(k, 'null'::jsonb) k, r from jsonb_to_recordset(p_rows) as z(d text, f boolean, c integer, t text, k jsonb, r boolean)
  ), old as (
    select m.doi, m.status, m.cited_by, m.notices from public.crossref_metrics m join x on x.d = m.doi
  ), up as (
    insert into public.crossref_metrics as m (doi, status, cited_by, title, notices, retracted, checked_at, changed_at, last_try_at)
    select d, case when f then 'found' else 'not_found' end, c, t, k, coalesce(r, false), now(), now(), now() from x order by d
    on conflict (doi) do update set
      status = excluded.status,
      cited_by = coalesce(excluded.cited_by, m.cited_by),   -- 잠시 조회되지 않아도 이전 값을 지우지 않는다
      title = coalesce(excluded.title, m.title),
      notices = case when excluded.status = 'found' then excluded.notices else m.notices end,
      retracted = case when excluded.status = 'found' then excluded.retracted else m.retracted end,
      changed_at = case when (m.status, m.cited_by, m.notices) is distinct from (excluded.status, coalesce(excluded.cited_by, m.cited_by), excluded.notices) then now() else m.changed_at end,
      checked_at = now(), last_error = null, fails = 0
    returning m.doi, m.status, m.cited_by, m.notices
  )
  select count(*) into n from up left join old using (doi)
   where old.doi is null or (old.status, old.cited_by, old.notices) is distinct from (up.status, up.cited_by, up.notices);

  insert into public.crossref_history as h (doi, month, cited_by)
  select x.d, date_trunc('month', now() at time zone 'Asia/Seoul')::date, x.c
  from jsonb_to_recordset(p_rows) as x(d text, c integer)
  where x.c is not null and x.c is distinct from (select p.cited_by from public.crossref_history p where p.doi = x.d order by p.month desc limit 1)
  order by x.d
  on conflict (doi, month) do update set cited_by = excluded.cited_by;
  return n;
end $$;

create function public.crossref_fail(p_dois text[], p_error text) returns void
language sql security definer set search_path = ''
as $$ update public.crossref_metrics set last_error = left(p_error, 300), fails = fails + 1 where doi = any(p_dois); $$;

revoke all on function public.collect_verify_secret(text), public.crossref_sync_targets(), public.crossref_pick(integer, text, text[]),
  public.crossref_save(jsonb), public.crossref_fail(text[], text), public.is_collect_admin() from public, anon, authenticated;
grant execute on function public.collect_verify_secret(text), public.crossref_sync_targets(), public.crossref_pick(integer, text, text[]),
  public.crossref_save(jsonb), public.crossref_fail(text[], text) to service_role;
grant execute on function public.is_collect_admin() to authenticated, service_role;

-- 4. 공개 사이트용 조회(정해진 값만)
create function public.lc_crossref(p_dois text[]) returns jsonb
language sql stable security definer set search_path = '' set statement_timeout = '5s'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('d', doi, 'c', cited_by, 't', title, 'r', retracted, 'at', checked_at)), '[]'::jsonb)
  from public.crossref_metrics
  where status = 'found' and doi = any (select lower(v) from unnest(p_dois[1:200]) v);
$$;

create function public.lc_crossref_lab(p_key text) returns jsonb
language sql stable security definer set search_path = '' set statement_timeout = '5s'
as $$
  with k as (
    select l.key from public.labs l where p_key ~ '^[0-9]{1,3}-[0-9]{1,7}$' and (l.key = p_key or l.duplicate_of = p_key)
  ), d as (
    select distinct on (x.doi) x.* from (
      select i.item_key, p.title, p.year, lower(coalesce(p.doi, r.doi)) doi
      from public.lab_items i
      left join public.papers p on p.paper_id = i.paper_id
      left join public.research_row_ids r on r.row_key = coalesce(i.research_key, i.paper_id)
      where i.lab_key in (select key from k) and i.kind = 'paper'
    ) x where x.doi is not null order by x.doi, x.year nulls last
  )
  select coalesce(jsonb_agg(jsonb_build_object('k', d.item_key, 'n', d.title, 'y', d.year, 'd', d.doi, 'c', m.cited_by, 't', m.title,
           'r', m.retracted, 'at', m.checked_at,
           'h', (select jsonb_agg(jsonb_build_array(h.month, h.cited_by) order by h.month) from public.crossref_history h where h.doi = d.doi))
         order by m.cited_by desc nulls last), '[]'::jsonb)
  from d join public.crossref_metrics m on m.doi = d.doi and m.status = 'found' and m.cited_by is not null;
$$;
revoke all on function public.lc_crossref(text[]), public.lc_crossref_lab(text) from public;
grant execute on function public.lc_crossref(text[]), public.lc_crossref_lab(text) to anon, authenticated, service_role;

-- 5. 관리자 화면 요약
create function public.collect_stats() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.collect_admins where user_id = (select auth.uid())) then return null; end if;
  return (select jsonb_build_object(
    'last_success', (select max(finished_at) from public.collect_logs where status in ('success','partial','no_data')),
    'runs_7d', (select count(*) from public.collect_logs where started_at > now() - interval '7 days' and status <> 'running'),
    'ok_7d', (select count(*) from public.collect_logs where started_at > now() - interval '7 days' and status in ('success','no_data')),
    'checked_24h', (select count(*) from public.crossref_metrics where checked_at > now() - interval '24 hours'),
    'changed_24h', (select coalesce(sum(changed), 0) from public.collect_logs where started_at > now() - interval '24 hours'),
    'targets', (select count(*) from public.crossref_metrics),
    'checked', (select count(*) from public.crossref_metrics where checked_at is not null),
    'found', (select count(*) from public.crossref_metrics where status = 'found'),
    'retracted', (select count(*) from public.crossref_metrics where retracted),
    'failing', (select count(*) from public.crossref_metrics where last_error is not null)));
end $$;
revoke all on function public.collect_stats() from public, anon;
grant execute on function public.collect_stats() to authenticated;

create function private.invoke_collect(p_body jsonb) returns bigint
language sql security definer set search_path = ''
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'collect_project_url') || '/functions/v1/collect-crossref',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'collect_cron_secret')),
    body := p_body, timeout_milliseconds := 150000);
$$;
revoke all on function private.invoke_collect(jsonb) from public, anon, authenticated;
