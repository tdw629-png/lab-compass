-- pg_net은 한 묶음의 요청이 모두 끝나야 다음을 보냄. 1~2분 걸리는 수집 요청 뒤에서 방문자의 원문 요청이 기다리던 문제를 고침
-- 수집 함수는 연결이 끊겨도 끝까지 실행되므로(2026-12-30 확인) 5초 뒤 연결만 끊음. 결과는 collect_logs에 남음
do $do$ declare r record; c text; n integer := 0; begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and p.proname in ('invoke_collect', 'invoke_oa', 'invoke_pmc', 'invoke_new') loop
    c := pg_get_functiondef(r.oid);
    if c !~ 'timeout_milliseconds := \d+' then raise exception '% 내용이 예상과 다름', r.proname; end if;
    execute regexp_replace(c, 'timeout_milliseconds := \d+', 'timeout_milliseconds := 5000'); n := n + 1;
  end loop;
  if n <> 4 then raise exception '함수 수가 예상과 다름: %', n; end if;
end $do$;
