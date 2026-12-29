-- 시간 상한에 걸려 고르기만 하고 받지 못한 논문을 다음 정기 수집에서 가장 먼저 받게 한다.
do $do$
declare d text := pg_get_functiondef('public.crossref_sync_targets'::regproc); o text := E'begin\n  insert into public.crossref_metrics as m (doi, linked)';
begin
  if position(o in d) = 0 then raise exception '함수 내용이 예상과 다름'; end if;
  execute replace(d, o, E'begin\n  update public.crossref_metrics set last_try_at = null\n  where last_error is null and last_try_at < now() - interval ''5 minutes'' and (checked_at is null or checked_at < last_try_at);\n\n  insert into public.crossref_metrics as m (doi, linked)');
  -- 실패 없이 시간 상한에서 멈춘 실행은 정상으로 센다.
  d := pg_get_functiondef('public.collect_stats'::regproc); o := $q$and status in ('success','no_data')),$q$;
  if position(o in d) = 0 then raise exception '통계 함수 내용이 예상과 다름'; end if;
  execute replace(d, o, $q$and (status in ('success','no_data') or (status = 'partial' and failed = 0))),$q$);
end $do$;
