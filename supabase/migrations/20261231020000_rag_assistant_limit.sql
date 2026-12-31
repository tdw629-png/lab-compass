-- AI 도우미(rag-assistant) 호출 한도. 기존 표와 함수는 바꾸지 않음
-- Gemini의 1분당 한도를 논문 요약·질문과 함께 쓰므로 전체 1분 8회까지만. 하루와 IP 한도는 rag_allow를 그대로 씀
create or replace function public.rag_answer_allow(p_ip_hash text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.rag_usage where at > now() - interval '1 minute') >= 8 then return 'minute'; end if;
  return public.rag_allow(p_ip_hash);
end $$;
revoke execute on function public.rag_answer_allow(text) from public, anon, authenticated;
grant execute on function public.rag_answer_allow(text) to service_role;
-- 되돌리기: drop function public.rag_answer_allow(text);
