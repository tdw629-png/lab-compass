-- 공개 원문 자동 확인. research_oa_index.flags 한 글자가 논문 한 편이다.
--   '-' 미확인, '0' 공개 원문 없음, '1' 사이트에서 바로 열림, '2' 출판사 페이지에서 무료로 읽을 수 있음
create table public.oa_hosts (            -- PDF를 실제로 받아 본 결과(사이트 주소별)
  host text primary key,
  ok integer not null default 0,
  bad integer not null default 0,
  checked_at timestamptz not null default now()
);
create table public.oa_scan_state (
  id boolean primary key default true check (id),
  locked_until timestamptz
);
insert into public.oa_scan_state default values;
alter table public.oa_hosts enable row level security;
alter table public.oa_scan_state enable row level security;
revoke all on public.oa_hosts, public.oa_scan_state from anon, authenticated;
grant all on public.oa_hosts, public.oa_scan_state to service_role;

alter table public.collect_logs drop constraint collect_logs_mode_check;
alter table public.collect_logs add constraint collect_logs_mode_check check (mode in ('hourly','retry','dois','oa'));

-- 겹쳐 돌지 않게 잠그고, DB 용량이 400MB를 넘으면 멈춘다(원문 임시 보관 80MB를 더해도 무료 한도 500MB 안).
create function public.oa_claim() returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_database_size(current_database()) > 400 * 1024 * 1024 then return 'db_full'; end if;
  update public.oa_scan_state set locked_until = now() + interval '3 minutes' where locked_until is null or locked_until < now();
  return case when found then 'ok' else 'busy' end;
end $$;
create function public.oa_release() returns void language sql security definer set search_path = ''
as $$ update public.oa_scan_state set locked_until = null $$;

-- 아직 확인하지 않은 논문을 고른다. 연구실과 연결된 표(12, 13)를 먼저, 그다음은 표 번호 순서(최근 자료부터).
create function public.oa_next(p_n integer) returns table (t smallint, i integer, doi text)
language plpgsql security definer set search_path = ''
as $$
declare tn smallint; col integer;
begin
  return query
    select split_part(p.paper_id, '-', 1)::smallint, split_part(p.paper_id, '-', 2)::integer, lower(p.doi)
    from public.papers p join public.research_oa_index x on x.table_no = split_part(p.paper_id, '-', 1)::smallint
    where p.doi ~ '^10\.\d{4,9}/\S+$' and p.paper_id ~ '^1[23]-\d+$' and substr(x.flags, split_part(p.paper_id, '-', 2)::integer + 1, 1) = '-'
    limit p_n;
  if found then return; end if;
  select x.table_no into tn from public.research_oa_index x where x.table_no >= 22 and position('-' in x.flags) > 0 order by x.table_no limit 1;
  if tn is null then return; end if;
  col := case when tn between 32 and 37 then 7 else 5 end;
  return query
    with pos as materialized (
      select g - 1 as j from public.research_oa_index x, generate_series(position('-' in x.flags), length(x.flags)) g
      where x.table_no = tn and substr(x.flags, g, 1) = '-' order by g limit p_n
    ), r as (
      select c.row_from + (e.o - 1)::integer as j, lower(trim(e.v ->> col)) d
      from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) with ordinality e(v, o)
      where c.table_no = tn and c.row_from <= (select max(p.j) from pos p) and c.row_from + c.row_count > (select min(p.j) from pos p)
    )
    select tn, p.j, case when r.d ~ '^10\.\d{4,9}/\S+$' and length(r.d) <= 250 then r.d end from pos p left join r on r.j = p.j order by p.j;
end $$;

-- 결과 저장: 표시 글자를 바꾸고, 사이트에서 열 수 있는 주소만 후보에 더한다.
create function public.oa_save(p_rows jsonb, p_hosts jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.original_candidates (kind, ident, url, source, oa_status, license, checked_at)
  select distinct on (d) 'paper', d, u, '공개 원문 (Semantic Scholar 확인)', s, l, now()
  from jsonb_to_recordset(p_rows) as x(d text, f text, u text, s text, l text) where f = '1' and u is not null and d is not null
  on conflict do nothing;

  update public.research_oa_index x set updated_at = now(), flags = (
    select string_agg(coalesce(z.f, substr(x.flags, g, 1)), '' order by g)
    from generate_series(1, length(x.flags)) g
    left join (select i, min(f) f from jsonb_to_recordset(p_rows) as r(t smallint, i integer, f text) where r.t = x.table_no and f in ('0','1','2') group by i) z on z.i + 1 = g)
  where x.table_no in (select distinct r.t from jsonb_to_recordset(p_rows) as r(t smallint));

  insert into public.oa_hosts as h (host, ok, bad)
  select z.h, sum(z.ok), sum(z.bad) from jsonb_to_recordset(p_hosts) as z(h text, ok integer, bad integer) group by z.h
  on conflict (host) do update set ok = h.ok + excluded.ok, bad = h.bad + excluded.bad, checked_at = now();
  select count(*) into n from jsonb_to_recordset(p_rows) as x(f text) where f = '1';
  return n;
end $$;

-- 화면용: 표마다 표시 글자열
create function public.lc_oa_flags() returns jsonb
language sql stable security definer set search_path = '' set statement_timeout = '8s'
as $$ select jsonb_object_agg(table_no, flags) from public.research_oa_index $$;

-- 전체를 다시 만들 때 이미 확인한 표시('0','2')를 지우지 않게 한다.
do $do$
declare d text := pg_get_functiondef('public.build_oa_index'::regproc); o text := $q$when x.checked then '0' else '-' end, '' order by g.j), now()$q$; c text;
begin
  if position(o in d) = 0 then raise exception 'build_oa_index 내용이 예상과 다름'; end if;
  execute replace(d, o, $q$when x.checked then '0' else coalesce(nullif((select substr(z.flags, g.j + 1, 1) from research_oa_index z where z.table_no = r.table_no), ''), '-') end, '' order by g.j), now()$q$);
  -- 원문 임시 보관을 150MB에서 80MB로 줄인다.
  c := pg_get_functiondef('public.original_cache_trim'::regproc);
  if position('150000000' in c) = 0 then raise exception 'original_cache_trim 내용이 예상과 다름'; end if;
  execute replace(c, '150000000', '80000000');
end $do$;

revoke all on function public.oa_claim(), public.oa_release(), public.oa_next(integer), public.oa_save(jsonb, jsonb), public.lc_oa_flags() from public, anon, authenticated;
grant execute on function public.oa_claim(), public.oa_release(), public.oa_next(integer), public.oa_save(jsonb, jsonb) to service_role;
grant execute on function public.lc_oa_flags() to anon, authenticated, service_role;
