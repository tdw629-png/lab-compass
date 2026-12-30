-- 운영 모니터링(monitor.html)용 상태값. 읽기만 하며, 관리자(collect_admins)가 아니면 null
-- 정상·경고 판정과 원인 설명은 화면 쪽 monitor-rules.js가 함. 기존 표와 함수는 바꾸지 않음
create or replace function public.monitor_snapshot() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare since timestamptz := now() - interval '24 hours';
begin
  if not exists (select 1 from public.collect_admins where user_id = (select auth.uid())) then return null; end if;
  return jsonb_build_object(
    'at', now(),
    'db', jsonb_build_object(
      'mb', round(pg_database_size(current_database()) / 1048576.0, 1),
      'cache_mb', round(pg_total_relation_size('public.original_cache') / 1048576.0, 1),
      'cache_live_mb', (select round(coalesce(sum(pg_column_size(b64)), 0) / 1048576.0, 1) from public.original_cache),
      'top', (select jsonb_agg(jsonb_build_object('name', q.relname, 'mb', q.mb) order by q.mb desc) from (
        select c.relname, round(pg_total_relation_size(c.oid) / 1048576.0, 1) mb from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' order by pg_total_relation_size(c.oid) desc limit 5) q)),
    'jobs', (
      with l as (
        select case when mode = 'hourly' then 'crossref' when mode = 'new' then 'new' when mode = 'oa' and samples ->> 'job' = 'pmc' then 'pmc' when mode = 'oa' then 'oa' end id, status, started_at, finished_at, error
        from public.collect_logs where mode in ('hourly', 'oa', 'new') and status <> 'running' and started_at > now() - interval '8 days'),
      d(id, cron, todo) as (values
        ('crossref', 'crossref-hourly', true),
        ('oa', 'open-access-scan', exists (select 1 from public.research_oa_index where table_no >= 22 and flags ~ '[-34]')),
        ('pmc', 'pmc-scan', exists (select 1 from public.pmc_scan_state where next_row < total)),
        ('new', 'new-papers-daily', true))
      select jsonb_agg(jsonb_build_object('id', d.id, 'todo', d.todo, 'active', coalesce(j.active, false), 'schedule', j.schedule,
        'last_ok', (select max(finished_at) from l where l.id = d.id and status in ('success', 'partial', 'no_data')),
        'runs', (select count(*) from l where l.id = d.id and started_at > since),
        'failed', (select count(*) from l where l.id = d.id and started_at > since and status = 'failed'),
        'last_error', (select left(error, 160) from l where l.id = d.id and status = 'failed' and started_at > since order by started_at desc limit 1)))
      from d left join cron.job j on j.jobname = d.cron),
    'visits', jsonb_build_object(
      'total', (select count(*) from public.service_logs where occurred_at > since),
      'errors', (select count(*) from public.service_logs where occurred_at > since and level = 'error'),
      'by', (select coalesce(jsonb_agg(jsonb_build_object('event', e.event_name, 'code', e.code, 'source', e.source, 'n', e.n, 'last', e.last) order by e.n desc), '[]') from (
        select event_name, code, source, count(*) n, max(occurred_at) last from public.service_logs where occurred_at > since and level = 'error' group by 1, 2, 3 order by 4 desc limit 5) e)));
end $$;
revoke all on function public.monitor_snapshot() from public, anon, authenticated;
grant execute on function public.monitor_snapshot() to authenticated;
