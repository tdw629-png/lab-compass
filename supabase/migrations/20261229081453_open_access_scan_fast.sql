-- 표시 글자열을 한 번에 펼쳐 읽어 빠르게 한다(결과 동일).
create or replace function public.oa_index_ones() returns trigger
language plpgsql set search_path to 'public'
as $$
begin
  new.ones := (select string_agg((o - 1)::text, ',' order by o) from string_to_table(new.flags, null) with ordinality s(c, o) where c = '1');
  return new;
end $$;

create or replace function public.oa_next(p_n integer) returns table (t smallint, i integer, doi text)
language plpgsql security definer set search_path = ''
as $$
declare tn smallint; col integer; js integer[]; lo integer; hi integer;
begin
  return query
    with s as materialized (
      select x.table_no, (e.o - 1)::integer j from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o) where x.table_no in (12, 13) and e.c = '-')
    select s.table_no, s.j, lower(p.doi) from s join public.papers p on p.paper_id = s.table_no || '-' || s.j
    where p.doi ~ '^10\.\d{4,9}/\S+$' limit p_n;
  if found then return; end if;
  select x.table_no into tn from public.research_oa_index x where x.table_no >= 22 and position('-' in x.flags) > 0 order by x.table_no limit 1;
  if tn is null then return; end if;
  col := case when tn between 32 and 37 then 7 else 5 end;
  select array_agg(q.j), min(q.j), max(q.j) into js, lo, hi from (
    select (e.o - 1)::integer j from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
    where x.table_no = tn and e.c = '-' order by e.o limit p_n) q;
  return query
    with r as materialized (
      select c.row_from + (e.o - 1)::integer j, lower(trim(e.v ->> col)) d
      from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) with ordinality e(v, o)
      where c.table_no = tn and c.row_from <= hi and c.row_from + c.row_count > lo)
    select tn, a.j, case when r.d ~ '^10\.\d{4,9}/\S+$' and length(r.d) <= 250 then r.d end from unnest(js) a(j) left join r on r.j = a.j order by a.j;
end $$;

create or replace function public.oa_save(p_rows jsonb, p_hosts jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.original_candidates (kind, ident, url, source, oa_status, license, checked_at)
  select distinct on (d) 'paper', d, u, '공개 원문 (Semantic Scholar 확인)', s, l, now()
  from jsonb_to_recordset(p_rows) as x(d text, f text, u text, s text, l text) where f = '1' and u is not null and d is not null
  on conflict do nothing;

  with r as materialized (
    select t, i, max(f) f from jsonb_to_recordset(p_rows) as z(t smallint, i integer, f text) where f in ('0','1','2') group by t, i
  ), nf as materialized (
    select x.table_no, string_agg(coalesce(r.f, e.c), '' order by e.o) flags
    from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
    left join r on r.t = x.table_no and r.i = e.o - 1
    where x.table_no in (select distinct r2.t from r r2) group by x.table_no)
  update public.research_oa_index x set flags = nf.flags, updated_at = now() from nf where nf.table_no = x.table_no;

  insert into public.oa_hosts as h (host, ok, bad)
  select z.h, sum(z.ok), sum(z.bad) from jsonb_to_recordset(p_hosts) as z(h text, ok integer, bad integer) group by z.h
  on conflict (host) do update set ok = h.ok + excluded.ok, bad = h.bad + excluded.bad, checked_at = now();
  select count(*) into n from jsonb_to_recordset(p_rows) as x(f text) where f = '1';
  return n;
end $$;
