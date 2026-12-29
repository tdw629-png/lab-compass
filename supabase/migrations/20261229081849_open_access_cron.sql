-- 공개 원문 확인: 5분마다. 확인할 논문이 남아 있을 때만 실행한다.
create or replace function private.invoke_oa(p_body jsonb) returns bigint
language sql security definer set search_path = ''
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'collect_project_url') || '/functions/v1/collect-oa',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'collect_cron_secret')),
    body := p_body, timeout_milliseconds := 150000);
$$;
revoke all on function private.invoke_oa(jsonb) from public, anon, authenticated;
select cron.schedule('open-access-scan', '*/5 * * * *', $$select private.invoke_oa('{}') where exists (select 1 from public.research_oa_index where table_no >= 22 and flags ~ '[-34]')$$);
