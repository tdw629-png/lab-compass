-- lc_api의 'rows' 조회를 표 전체 훑기에서 고유 키 조회로 바꾼다. 돌려주는 값과 권한은 그대로다.
-- 되돌리기: supabase/snapshots/20261229_lc_api_before.sql 실행
do $do$
declare d text := pg_get_functiondef('public.lc_api'::regproc); o text; w text; oa text; wa text;
begin
  o := $q$from (select raw, (case when %1$I ~ '^[0-9]+-[0-9]+$' then split_part(%1$I,'-',2)::int end) i from %2$I where %1$I like %3$L) z where i between %4$s and %5$s$q$;
  w := $q$from (select s.raw, g.i from generate_series(%4$s, %5$s) g(i) join %2$I s on s.%1$I = %6$L || g.i::text) z$q$;
  oa := $q$col, tbl, tn||'-%', x, y) into res;$q$;
  wa := $q$col, tbl, null, x, y, tn||'-') into res;$q$;
  if position(o in d) = 0 or position(oa in d) = 0 then raise exception 'lc_api 내용이 예상과 달라 바꾸지 않음'; end if;
  execute replace(replace(d, o, w), oa, wa);
end $do$;
