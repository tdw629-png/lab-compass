-- API로 호출하면 WHERE 없는 UPDATE가 막혀 잠금이 풀리지 않던 문제
create or replace function public.oa_release() returns void language sql security definer set search_path = ''
as $$ update public.oa_scan_state set locked_until = null where id $$;
