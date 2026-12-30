-- 임시 원문 보관 상한 50MB → 25MB. 최근 5분 안에 읽은 원문은 상한을 넘어도 지우지 않음(읽는 도중 끊기지 않게)
create or replace function public.original_cache_trim() returns void language plpgsql security definer set search_path to 'public' as $function$
declare total bigint; victim text;
begin
  delete from original_cache where accessed_at < now() - interval '24 hours';
  select coalesce(sum(length(b64)), 0) into total from original_cache;
  while total > 25000000 loop
    select id into victim from original_cache group by id having max(accessed_at) < now() - interval '5 minutes' order by max(accessed_at) asc limit 1;
    exit when victim is null;
    delete from original_cache where id = victim;
    select coalesce(sum(length(b64)), 0) into total from original_cache;
  end loop;
end $function$;
-- 지운 자리를 매일 19:10 UTC(한국 시간 새벽 4시 10분)에 돌려받음. 몇 초 동안 원문 열기가 멈출 수 있음
select cron.schedule('original-cache-vacuum', '10 19 * * *', 'vacuum full public.original_cache');
