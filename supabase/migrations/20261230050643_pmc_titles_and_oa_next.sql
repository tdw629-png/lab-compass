-- DOI가 없고 아직 찾아보지 않은 교수 연결 논문. 영문 제목부터
create or replace function public.title_next(p_n integer) returns table(paper_id text, title text, year integer)
language sql stable security definer set search_path = '' as $$
  select p.paper_id, p.title, p.year from public.papers p
  where p.table_no in (12, 13) and p.doi is null and p.year is not null and length(p.title) >= 12 and not exists (select 1 from public.paper_ids i where i.paper_id = p.paper_id)
  order by (p.title ~ '[가-힣]'), p.year desc, p.paper_id limit p_n $$;
revoke all on function public.title_next(integer) from public, anon, authenticated;
grant execute on function public.title_next(integer) to service_role;

-- 기존 공개 원문 확인(collect-oa)이 새로 찾은 DOI도 쓰게 함
create or replace function public.oa_next(p_n integer) returns table(t smallint, i integer, doi text, again boolean)
language plpgsql security definer set search_path to '' as $function$
declare tn smallint; col integer; js integer[]; lo integer; hi integer; ag boolean := false; want text[] := array['-'];
begin
  return query
    with s as materialized (
      select x.table_no, (e.o - 1)::integer j from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o) where x.table_no in (12, 13) and e.c = '-')
    select s.table_no, s.j, lower(coalesce(p.doi, d.doi)), false from s join public.papers p on p.paper_id = s.table_no || '-' || s.j left join public.paper_ids d on d.paper_id = p.paper_id
    where coalesce(p.doi, d.doi) ~ '^10\.\d{4,9}/\S+$' and length(coalesce(p.doi, d.doi)) <= 250 limit p_n;
  if found then return; end if;
  select x.table_no into tn from public.research_oa_index x where x.table_no >= 22 and position('-' in x.flags) > 0 order by x.table_no limit 1;
  if tn is null then
    ag := true; want := array['3','4'];
    return query
      select x.table_no, (e.o - 1)::integer, lower(coalesce(p.doi, d.doi)), true from public.research_oa_index x cross join lateral string_to_table(x.flags, null) with ordinality e(c, o)
      join public.papers p on p.paper_id = x.table_no || '-' || (e.o - 1) left join public.paper_ids d on d.paper_id = p.paper_id
      where x.table_no in (12, 13) and e.c = any(want) and coalesce(p.doi, d.doi) is not null limit p_n;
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
end $function$;

create or replace function private.invoke_pmc() returns bigint language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'collect_project_url') || '/functions/v1/collect-pmc',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'collect_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 150000) $$;
revoke all on function private.invoke_pmc() from public, anon, authenticated;
