-- PostgREST가 한 번에 1,000행까지 돌려주므로 고르는 수도 1,000으로 제한한다(고르기만 하고 받지 못하는 논문이 없도록).
create or replace function public.crossref_pick(p_n integer, p_mode text, p_dois text[] default null) returns setof text
language sql security definer set search_path = ''
as $$
  update public.crossref_metrics m set last_try_at = now()
  where m.doi in (
    select c.doi from public.crossref_metrics c
    where case p_mode when 'dois' then c.doi = any(p_dois) when 'retry' then c.last_error is not null
          else c.last_try_at is null or c.last_try_at < now() - interval '50 minutes' end
    order by c.last_try_at nulls first, c.linked desc, c.doi
    limit least(greatest(p_n, 1), 1000) for update skip locked)
  returning m.doi;
$$;
-- 첫 실행에서 고르기만 하고 받지 못한 200편을 되돌린다.
update public.crossref_metrics set last_try_at = null where checked_at is null and last_error is null;

-- 매시 12분 정기 수집, 매주 월요일 03:52(한국) 90일 지난 로그 정리
select cron.schedule('crossref-hourly', '12 * * * *', $$select private.invoke_collect('{"mode":"hourly"}')$$);
select cron.schedule('collect-log-cleanup', '52 18 * * 0', $$delete from public.collect_logs where started_at < now() - interval '90 days'; delete from cron.job_run_details where end_time < now() - interval '30 days'$$);
