-- 새 논문 자동 추가: PubMed에 새로 등록된 국내 대학 소속 논문을 95번 표(새논문)에 붙임
insert into public.research_tables (table_no, name, source, headers, row_count, chunk_size)
  select 95, '새논문', 'PubMed', headers, 0, 1000 from public.research_tables where table_no = 22 on conflict do nothing;
insert into public.research_oa_index (table_no, flags) values (95, '') on conflict do nothing;
insert into public.research_field_index (table_no, codes, basis) values (95, '', '학술지명(기존 자료 기준, 기본 의약·보건)') on conflict do nothing;
insert into public.pmc_scan_state (table_no, next_row, total) values (95, 0, 0) on conflict do nothing;

create table if not exists public.new_papers_state (id boolean primary key default true check (id), done_day date not null, locked_until timestamptz);
alter table public.new_papers_state enable row level security;
revoke all on public.new_papers_state from public, anon, authenticated;
insert into public.new_papers_state (done_day) values ('2026-12-17') on conflict do nothing; -- 기존 자료의 기준일

alter table public.collect_logs drop constraint collect_logs_mode_check;
alter table public.collect_logs add constraint collect_logs_mode_check check (mode in ('hourly', 'retry', 'dois', 'oa', 'new'));

create or replace function public.new_claim() returns jsonb language plpgsql security definer set search_path = '' as $$
declare d date;
begin
  if pg_database_size(current_database()) > 470 * 1024 * 1024 then return jsonb_build_object('state', 'db_full'); end if;
  if (select row_count from public.research_tables where table_no = 95) > 95000 then return jsonb_build_object('state', 'table_full'); end if;
  update public.new_papers_state set locked_until = now() + interval '4 minutes' where id and (locked_until is null or locked_until < now()) returning done_day into d;
  return case when d is null then jsonb_build_object('state', 'busy') else jsonb_build_object('state', 'ok', 'since', d - 2) end;
end $$;
create or replace function public.new_release() returns void language sql security definer set search_path = '' as $$ update public.new_papers_state set locked_until = null where id $$;
create or replace function public.new_finish(p_day date) returns void language sql security definer set search_path = '' as $$ update public.new_papers_state set done_day = greatest(done_day, p_day) where id $$;

-- 95번 표에 이미 있는 PMID
create or replace function public.new_have(p_pmids text[]) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e.v ->> 10), '{}') from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) e(v) where c.table_no = 95 and e.v ->> 10 = any(p_pmids) $$;

-- 기존 표에 있는 DOI·PMID와, 같은 학술지에 가장 많이 붙은 분야. 표를 나눠 불러 한 번에 몇 초만 걸리게 함
create or replace function public.new_match(p_dois text[], p_pmids text[], p_journals text[], p_from integer, p_to integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as materialized (select unnest(p_dois) x union select unnest(p_pmids)), wj as materialized (select unnest(p_journals) jr),
  r as materialized (
    select c.table_no t, (c.row_from + e.o - 1)::integer j, lower(e.v ->> (case when c.table_no between 32 and 37 then 7 else 5 end)) doi,
      case when c.table_no between 32 and 37 or c.table_no >= 72 then null else e.v ->> 10 end pm, e.v ->> 4 jr
    from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) with ordinality e(v, o) where c.table_no between p_from and p_to),
  k as (select x from w where x in (select doi from r where doi is not null) or x in (select pm from r where pm is not null)),
  codes as materialized (select i.table_no t, (s.o - 1)::integer j, s.c from public.research_field_index i cross join lateral string_to_table(i.codes, null) with ordinality s(c, o) where p_to <= 31 and i.table_no between p_from and p_to),
  f as (select r.jr, codes.c code, count(*) n from r join wj on wj.jr = r.jr join codes on codes.t = r.t and codes.j = r.j group by 1, 2),
  b as (select distinct on (jr) jr, code from f order by jr, n desc, code)
  select jsonb_build_object('known', coalesce((select jsonb_agg(x) from k), '[]'), 'field', coalesce((select jsonb_object_agg(jr, code) from b), '{}')) $$;

-- 뒤에 붙임. 행 순서가 곧 논문 번호(95-n)이므로 지우거나 끼워 넣지 않음
create or replace function public.new_save(p_rows jsonb, p_codes text) returns integer language plpgsql security definer set search_path = '' as $$
declare n0 integer; n integer := jsonb_array_length(p_rows); k integer := 0; cn integer; room integer; part jsonb;
begin
  if n = 0 or n > 5000 or length(p_codes) <> n or p_codes !~ '^[a-p]+$' then raise exception '새 논문 자료의 형식이 맞지 않음'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) v where jsonb_array_length(v) <> 11 or v ->> 10 !~ '^\d{1,9}$' or v ->> 1 !~ '^\d{4}$') then raise exception '새 논문 행의 형식이 맞지 않음'; end if;
  perform pg_advisory_xact_lock(771122);
  select row_count into n0 from public.research_tables where table_no = 95 for update;
  if exists (select 1 from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) e(v) join jsonb_array_elements(p_rows) v on v ->> 10 = e.v ->> 10 where c.table_no = 95) then raise exception '이미 넣은 논문이 섞여 있음'; end if;
  while k < n loop
    cn := (n0 + k) / 1000; room := least(1000 - (n0 + k) % 1000, n - k);
    select jsonb_agg(v order by o) into part from jsonb_array_elements(p_rows) with ordinality e(v, o) where o > k and o <= k + room;
    insert into public.research_chunks as c (table_no, chunk_no, row_from, row_count, rows) values (95, cn, cn * 1000, room, part)
      on conflict (table_no, chunk_no) do update set rows = c.rows || excluded.rows, row_count = c.row_count + excluded.row_count;
    k := k + room;
  end loop;
  update public.research_tables set row_count = n0 + n where table_no = 95;
  update public.research_oa_index set flags = flags || repeat('-', n), updated_at = now() where table_no = 95;
  update public.research_field_index set codes = codes || p_codes, updated_at = now() where table_no = 95;
  -- PMC에는 몇 주 늦게 올라오기도 해서 최근 3,000편은 매번 다시 확인
  update public.pmc_scan_state set total = n0 + n, next_row = least(next_row, greatest(0, n0 - 3000)), done_at = null where table_no = 95;
  return n;
end $$;
do $$ declare f text; begin
  foreach f in array array['new_claim()', 'new_release()', 'new_finish(date)', 'new_have(text[])', 'new_match(text[],text[],text[],integer,integer)', 'new_save(jsonb,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $$;

-- 공개 사이트용: 95번 표의 행만 돌려줌
create or replace function public.lc_new_papers() returns jsonb language sql stable security definer set search_path = '' set statement_timeout = '8s' as $$
  select coalesce(jsonb_agg(rows order by chunk_no), '[]') from public.research_chunks where table_no = 95 $$;
revoke all on function public.lc_new_papers() from public;
grant execute on function public.lc_new_papers() to anon, authenticated, service_role;

-- 새 논문을 먼저 확인하도록 순서만 바꿈
do $do$ declare c text; begin
  c := pg_get_functiondef('public.oa_next'::regproc);
  if position('x.table_no >= 22 and position(''-'' in x.flags) > 0 order by x.table_no limit 1' in c) = 0 then raise exception 'oa_next 내용이 예상과 다름'; end if;
  execute replace(c, 'x.table_no >= 22 and position(''-'' in x.flags) > 0 order by x.table_no limit 1', 'x.table_no >= 22 and position(''-'' in x.flags) > 0 order by (x.table_no = 95) desc, x.table_no limit 1');
  c := pg_get_functiondef('public.pmc_next'::regproc);
  if position('x.next_row < x.total order by x.table_no limit 1' in c) = 0 or position('or s.table_no >= 72 then null' in c) = 0 then raise exception 'pmc_next 내용이 예상과 다름'; end if;
  execute replace(replace(c, 'x.next_row < x.total order by x.table_no limit 1', 'x.next_row < x.total order by (x.table_no = 95) desc, x.table_no limit 1'), 'or s.table_no >= 72 then null', 'or s.table_no between 72 and 79 then null');
  c := pg_get_functiondef('public.collect_stats'::regproc);
  execute replace(c, 'mode <> ''oa''', 'mode not in (''oa'', ''new'')');
end $do$;

create or replace function private.invoke_new() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'collect_project_url') || '/functions/v1/collect-new',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'collect_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 150000) $$;
revoke all on function private.invoke_new() from public, anon, authenticated;

-- 매일 18:23 UTC(한국 시간 새벽 3시 23분)
select cron.schedule('new-papers-daily', '23 18 * * *', 'select private.invoke_new()');
