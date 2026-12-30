-- 임시 원문 보관 상한 80MB → 50MB(무료 DB 한도 500MB 여유 확보). 지워지는 것은 다시 받을 수 있는 임시 사본뿐
do $do$
declare c text := pg_get_functiondef('public.original_cache_trim'::regproc);
begin
  if position('80000000' in c) = 0 then raise exception 'original_cache_trim 내용이 예상과 다름'; end if;
  execute replace(c, '80000000', '50000000');
end $do$;
