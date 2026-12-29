-- '3','4': 공개 논문이지만 PDF를 받을 수 있는지 아직 판단하지 못함(3은 출판사 무료, 4는 저장소 사본). 미확인 논문을 다 본 뒤 한 번 더 확인한다.
drop function public.oa_next(integer);
create function public.oa_next(p_n integer) returns table (t smallint, i integer, doi text, again boolean)
language plpgsql security definer set search_path = ''
as $$
declare tn smallint; col integer; js integer[]; lo integer; hi integer; ag boolean := false; want text[] := array['-'];
begin
  return query
    with s as materialized (
      select x.table_no, (e.o - 1)::integer j from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o) where x.table_no in (12, 13) and e.c = '-')
    select s.table_no, s.j, lower(p.doi), false from s join public.papers p on p.paper_id = s.table_no || '-' || s.j
    where p.doi ~ '^10\.\d{4,9}/\S+$' and length(p.doi) <= 250 limit p_n;
  if found then return; end if;
  select x.table_no into tn from public.research_oa_index x where x.table_no >= 22 and position('-' in x.flags) > 0 order by x.table_no limit 1;
  if tn is null then
    ag := true; want := array['3','4'];
    return query
      select x.table_no, (e.o - 1)::integer, lower(p.doi), true from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
      join public.papers p on p.paper_id = x.table_no || '-' || (e.o - 1) where x.table_no in (12, 13) and e.c = any(want) and p.doi is not null limit p_n;
    if found then return; end if;
    select x.table_no into tn from public.research_oa_index x where x.table_no >= 22 and x.flags ~ '[34]' order by x.table_no limit 1;
    if tn is null then return; end if;
  end if;
  col := case when tn between 32 and 37 then 7 else 5 end;
  select array_agg(q.j), min(q.j), max(q.j) into js, lo, hi from (
    select (e.o - 1)::integer j from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
    where x.table_no = tn and e.c = any(want) order by e.o limit p_n) q;
  return query
    with r as materialized (
      select c.row_from + (e.o - 1)::integer j, lower(trim(e.v ->> col)) d
      from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) with ordinality e(v, o)
      where c.table_no = tn and c.row_from <= hi and c.row_from + c.row_count > lo)
    select tn, a.j, case when r.d ~ '^10\.\d{4,9}/\S+$' and length(r.d) <= 250 then r.d end, ag from unnest(js) a(j) left join r on r.j = a.j order by a.j;
end $$;
revoke all on function public.oa_next(integer) from public, anon, authenticated;
grant execute on function public.oa_next(integer) to service_role;

do $do$
declare d text := pg_get_functiondef('public.oa_save'::regproc); o text := $q$where f in ('0','1','2') group by$q$;
begin
  if position(o in d) = 0 then raise exception 'oa_save 내용이 예상과 다름'; end if;
  execute replace(d, o, $q$where f in ('0','1','2','3','4') group by$q$);
  -- 관리자 화면: 인용 수집 통계에서 공개 원문 확인을 분리하고, 원문 현황을 더한다.
  d := pg_get_functiondef('public.collect_stats'::regproc);
  if position($q$'failing',$q$ in d) = 0 then raise exception 'collect_stats 내용이 예상과 다름'; end if;
  d := replace(d, 'from public.collect_logs where', $q$from public.collect_logs where mode <> 'oa' and$q$);
  d := replace(d, $q$'failing',$q$, $q$'oa', (select jsonb_build_object('total', sum(length(flags)), 'left', sum(length(flags) - length(replace(flags, '-', ''))),
      'here', sum(length(flags) - length(replace(flags, '1', ''))), 'publisher', sum(length(flags) - length(translate(flags, '23', '')))) from public.research_oa_index where table_no >= 22),
    'failing',$q$);
  execute d;
end $do$;

update public.research_oa_index set flags = replace(flags, '2', '3') where position('2' in flags) > 0;
