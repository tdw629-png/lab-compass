-- 끝까지 확인하면 DB가 약 400MB가 될 것으로 보여, 멈추는 기준을 440MB로 올린다(무료 플랜 한도 500MB).
create or replace function public.oa_claim() returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if pg_database_size(current_database()) > 440 * 1024 * 1024 then return 'db_full'; end if;
  update public.oa_scan_state set locked_until = now() + interval '3 minutes' where locked_until is null or locked_until < now();
  return case when found then 'ok' else 'busy' end;
end $$;
