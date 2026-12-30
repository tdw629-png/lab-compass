-- 연구실 탐색 Agent의 AI 판단(lab-agent) 호출 한도. 기존 ai_usage·ai_allow(요약·질문용)와 따로 셈 (2026-12-30 적용)
-- Gemini의 1분당 호출 한도를 기존 AI(ai-read)와 함께 쓰므로 전체 1분 8회까지만. 넘으면 화면이 정해진 규칙으로 실행
create table if not exists public.agent_usage (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  at timestamptz not null default now()
);
comment on table public.agent_usage is '연구실 탐색 Agent의 AI 판단 호출 횟수. 2일 뒤 지움. 요청 문장과 IP 원문은 저장하지 않음';
create index if not exists agent_usage_at_idx on public.agent_usage (at);
alter table public.agent_usage enable row level security;
revoke all on public.agent_usage from public, anon, authenticated;

create or replace function public.agent_allow(p_ip_hash text) returns text
language plpgsql security definer set search_path = public as $$
begin
  delete from agent_usage where at < now() - interval '2 days';
  if (select count(*) from agent_usage where at > now() - interval '1 minute') >= 8 then return 'minute'; end if;
  if (select count(*) from agent_usage where at > now() - interval '1 day') >= 600 then return 'daily'; end if;
  if (select count(*) from agent_usage where ip_hash = p_ip_hash and at > now() - interval '1 hour') >= 200 then return 'ip'; end if;
  insert into agent_usage(ip_hash) values (left(coalesce(p_ip_hash, '?'), 64));
  return 'ok';
end $$;
revoke execute on function public.agent_allow(text) from public, anon, authenticated;
grant execute on function public.agent_allow(text) to service_role;
