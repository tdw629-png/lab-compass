-- 강의실처럼 여러 명이 같은 IP를 쓰는 경우를 위해 IP당 1시간 20회 → 100회. 하루 전체 300회는 그대로 (2026-12-22 적용)
create or replace function public.ai_allow(p_ip text, p_kind text) returns text language plpgsql security definer set search_path=public as $$
begin
  delete from ai_usage where at < now() - interval '2 days';
  if (select count(*) from ai_usage where at > now() - interval '1 day') >= 300 then return 'daily'; end if;
  if (select count(*) from ai_usage where ip = p_ip and at > now() - interval '1 hour') >= 100 then return 'ip'; end if;
  insert into ai_usage(ip, kind) values (left(coalesce(p_ip,'?'),64), left(p_kind,20));
  return 'ok';
end $$;
revoke execute on function public.ai_allow(text, text) from public, anon, authenticated;
grant execute on function public.ai_allow(text, text) to service_role;
