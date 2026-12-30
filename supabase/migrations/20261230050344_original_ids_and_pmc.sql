-- 1) DOI가 없던 교수 연결 논문의 번호. 제목과 연도가 정확히 같을 때만 넣음. papers 표는 바꾸지 않음
create table if not exists public.paper_ids (
  paper_id text primary key, doi text, pmid text, src text not null, checked_at timestamptz not null default now()
);
comment on table public.paper_ids is 'DOI가 없던 논문의 DOI·PMID. 제목·연도 일치로 찾음. doi와 pmid가 모두 비면 찾아봤지만 없던 것';
alter table public.paper_ids enable row level security;
revoke all on public.paper_ids from public, anon, authenticated;

create or replace function public.lc_paper_ids(p_keys text[]) returns jsonb
language sql stable security definer set search_path = '' set statement_timeout = '5s' as $$
  select coalesce(jsonb_object_agg(paper_id, jsonb_build_array(doi, pmid)), '{}'::jsonb) from public.paper_ids
  where paper_id = any(p_keys[1:300]) and (doi is not null or pmid is not null) $$;
revoke execute on function public.lc_paper_ids(text[]) from public;
grant execute on function public.lc_paper_ids(text[]) to anon, authenticated, service_role;

-- 2) PMC 확인 진행 위치
create table if not exists public.pmc_scan_state (table_no smallint primary key, next_row integer not null default 0, total integer not null, done_at timestamptz);
alter table public.pmc_scan_state enable row level security;
revoke all on public.pmc_scan_state from public, anon, authenticated;
insert into public.pmc_scan_state(table_no, total) select table_no, length(flags) from public.research_oa_index on conflict do nothing;
create table if not exists public.pmc_scan_lock (id boolean primary key default true check (id), locked_until timestamptz);
alter table public.pmc_scan_lock enable row level security;
revoke all on public.pmc_scan_lock from public, anon, authenticated;
insert into public.pmc_scan_lock(id) values (true) on conflict do nothing;

create or replace function public.pmc_claim() returns text language plpgsql security definer set search_path = '' as $$
begin
  update public.pmc_scan_lock set locked_until = now() + interval '3 minutes' where id and (locked_until is null or locked_until < now());
  return case when found then 'ok' else 'busy' end;
end $$;
create or replace function public.pmc_release() returns void language sql security definer set search_path = '' as $$ update public.pmc_scan_lock set locked_until = null where id $$;

-- 아직 사이트에서 못 여는 논문의 번호를 순서대로 돌려줌. upto는 다음에 시작할 위치
create or replace function public.pmc_next(p_n integer) returns table(t smallint, i integer, pmid text, doi text, upto integer)
language plpgsql security definer set search_path = '' as $$
declare s record; hi integer; dc integer; pc integer;
begin
  select x.* into s from public.pmc_scan_state x where x.next_row < x.total order by x.table_no limit 1;
  if s is null then return; end if;
  hi := least(s.total, s.next_row + p_n);
  if s.table_no in (12, 13) then
    return query select s.table_no, g, d.pmid, lower(coalesce(p.doi, d.doi)), hi
      from generate_series(s.next_row, hi - 1) g join public.research_oa_index x on x.table_no = s.table_no
      left join public.papers p on p.paper_id = s.table_no || '-' || g left join public.paper_ids d on d.paper_id = s.table_no || '-' || g
      where substr(x.flags, g + 1, 1) <> '1' and (p.doi is not null or d.doi is not null or d.pmid is not null);
  else
    dc := case when s.table_no between 32 and 37 then 7 else 5 end; pc := case when s.table_no between 32 and 37 or s.table_no >= 72 then null else 10 end;
    return query with f as materialized (select x.flags from public.research_oa_index x where x.table_no = s.table_no),
      r as (select c.row_from + (e.o - 1)::integer j, case when pc is null then null else trim(e.v ->> pc) end pm, lower(trim(e.v ->> dc)) d
        from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) with ordinality e(v, o)
        where c.table_no = s.table_no and c.row_from < hi and c.row_from + c.row_count > s.next_row)
      select s.table_no, r.j, case when r.pm ~ '^\d{1,9}$' then r.pm end, case when r.d ~ '^10\.\d{4,9}/\S+$' and length(r.d) <= 250 then r.d end, hi
      from r, f where r.j >= s.next_row and r.j < hi and substr(f.flags, r.j + 1, 1) <> '1' and (r.pm ~ '^\d{1,9}$' or r.d ~ '^10\.\d{4,9}/\S+$');
  end if;
  if not found then return query select s.table_no, null::integer, null::text, null::text, hi; end if;
end $$;

-- 사이트에서 열 수 있다고 확인된 행을 '1'로 바꾸고 위치를 옮김
create or replace function public.pmc_save(p_t integer, p_upto integer, p_rows integer[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer := 0; f text; k integer;
begin
  perform pg_advisory_xact_lock(771122);
  if array_length(p_rows, 1) > 0 then
    select flags into f from public.research_oa_index where table_no = p_t;
    foreach k in array p_rows loop
      if substr(f, k + 1, 1) <> '1' and k < length(f) then f := overlay(f placing '1' from k + 1 for 1); n := n + 1; end if;
    end loop;
    if n > 0 then update public.research_oa_index set flags = f, updated_at = now() where table_no = p_t; end if;
  end if;
  update public.pmc_scan_state set next_row = greatest(next_row, p_upto), done_at = case when p_upto >= total then now() end where table_no = p_t;
  return n;
end $$;

-- 3) 기존 확인(oa_save)이 PMC로 찾은 '1'을 덮어쓰지 않게 함
create or replace function public.oa_save(p_rows jsonb, p_hosts jsonb) returns integer
language plpgsql security definer set search_path to '' as $function$
declare n integer;
begin
  perform pg_advisory_xact_lock(771122);
  insert into public.original_candidates (kind, ident, url, source, oa_status, license, checked_at)
  select distinct on (d) 'paper', d, u, '공개 원문 (Semantic Scholar 확인)', s, l, now()
  from jsonb_to_recordset(p_rows) as x(d text, f text, u text, s text, l text) where f = '1' and u is not null and d is not null
  on conflict do nothing;

  with r as materialized (
    select t, i, max(f) f from jsonb_to_recordset(p_rows) as z(t smallint, i integer, f text) where f in ('0','1','2','3','4') group by t, i
  ), nf as materialized (
    select x.table_no, string_agg(case when e.c = '1' then '1' else coalesce(r.f, e.c) end, '' order by e.o) flags
    from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
    left join r on r.t = x.table_no and r.i = e.o - 1
    where x.table_no in (select distinct r2.t from r r2) group by x.table_no)
  update public.research_oa_index x set flags = nf.flags, updated_at = now() from nf where nf.table_no = x.table_no;

  insert into public.oa_hosts as h (host, ok, bad)
  select z.h, sum(z.ok), sum(z.bad) from jsonb_to_recordset(p_hosts) as z(h text, ok integer, bad integer) group by z.h
  on conflict (host) do update set ok = h.ok + excluded.ok, bad = h.bad + excluded.bad, checked_at = now();
  select count(*) into n from jsonb_to_recordset(p_rows) as x(f text) where f = '1';
  return n;
end $function$;

-- 4) DOI가 없는 논문도 제목으로 찾아 열 수 있게 함
create or replace function public.request_resolve(p_kind text, p_ident text) returns text
language plpgsql security definer set search_path to 'public' as $function$
declare k text := lower(trim(coalesce(p_kind,''))); i text := trim(coalesce(p_ident,'')); fid text; pid text; d paper_ids%rowtype;
begin
  if k in ('paper','report') and i ~* '^key:[0-9]{1,3}-[0-9]{1,7}$' then
    i := lower(i); pid := substr(i, 5);
    if not exists (select 1 from original_candidates where kind=k and ident=i) then
      if k <> 'paper' or pid !~ '^1[23]-' then return 'notfound'; end if;
      select * into d from paper_ids where paper_id = pid;
      if d.doi is not null then i := lower(d.doi);
      elsif d.pmid is not null then i := 'pmid:' || d.pmid;
      elsif found and d.checked_at > now() - interval '30 days' then return 'notfound';
      elsif not exists (select 1 from papers where paper_id = pid and length(title) >= 10) then return 'notfound'; end if;
    end if;
  elsif k = 'paper' then i := lower(i);
    if i !~ '^(10\.\d{4,9}/\S{1,200}|pmid:\d{1,9})$' then return 'invalid'; end if;
  elsif k = 'patent' then i := upper(i);
    if i !~ '^[A-Z]{2}[0-9A-Z]{4,20}$' then return 'invalid'; end if;
  else return 'invalid'; end if;
  fid := 'r' || substr(md5(k || ':' || i), 1, 25);
  return original_enqueue(fid, jsonb_build_object('id', fid, 'resolve', jsonb_build_object('kind', k, 'ident', i))) || ':' || fid;
end $function$;

do $$ declare f text; begin
  foreach f in array array['pmc_claim()','pmc_release()','pmc_next(integer)','pmc_save(integer,integer,integer[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $$;
