-- DB가 470MB를 넘으면 쉬게 함(무료 한도 500MB). 이 작업은 표시값과 DOI만 저장해 용량을 거의 쓰지 않음
create or replace function public.pmc_claim() returns text language plpgsql security definer set search_path = '' as $$
begin
  if pg_database_size(current_database()) > 470 * 1024 * 1024 then return 'db_full'; end if;
  update public.pmc_scan_lock set locked_until = now() + interval '3 minutes' where id and (locked_until is null or locked_until < now());
  return case when found then 'ok' else 'busy' end;
end $$;
revoke all on function public.pmc_claim() from public, anon, authenticated;
grant execute on function public.pmc_claim() to service_role;

-- 5분마다. 남은 대상이 있을 때만 부름
select cron.schedule('pmc-scan', '2-59/5 * * * *', $$select private.invoke_pmc() where exists (select 1 from public.pmc_scan_state where next_row < total) or exists (select 1 from public.title_next(1))$$);
