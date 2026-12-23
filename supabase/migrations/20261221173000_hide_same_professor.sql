-- 랩나침반: 같은 교수가 두 번 들어간 연구실 29쌍 숨김 + 기존 목록 안의 중복도 사이트에서 숨기도록 조회 함수 보완 (2026-12-21)
-- 새 목록 행을 먼저, 기존 목록의 중복 표시는 뒤에 보내 예전 화면 코드와도 호환됩니다.
-- 행을 지우지 않고 duplicate_of(같은 교수의 대표 연구실)만 표시합니다.
begin;
CREATE OR REPLACE FUNCTION public.lc_api(op text, a jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET statement_timeout TO '20s'
AS $function$
declare tn int; x int; y int; f int; tbl text; col text; dupc text; res jsonb; fid text; ks text[];
begin
  case op
  when 'rows', 'more' then
    tn := (a->>'t')::int;
    select s.tb, s.cl, s.dc into tbl, col, dupc from (values
      (2,'notices','key','null'),(3,'notices','key','null'),(6,'schools','key','null'),(7,'labs','key','duplicate_of'),(11,'labs','key','null'),
      (12,'papers','paper_id','null'),(13,'papers','paper_id','null'),(15,'patents','row_key','null'),(16,'patents','row_key','null'),
      (17,'projects','row_key','null'),(18,'projects','row_key','null')) s(no,tb,cl,dc) where s.no = tn;
    if tbl is null then raise exception 'table'; end if;
    if op = 'rows' then
      x := (a->>'a')::int; y := (a->>'b')::int;
      if x < 0 or y < x or y - x > 5000 then raise exception 'range'; end if;
      execute format($q$select jsonb_build_array(jsonb_build_object('r', coalesce(jsonb_agg(raw order by i),'[]'::jsonb), 'n', count(*)::int))
        from (select raw, (case when %1$I ~ '^[0-9]+-[0-9]+$' then split_part(%1$I,'-',2)::int end) i from %2$I where %1$I like %3$L) z where i between %4$s and %5$s$q$,
        col, tbl, tn||'-%', x, y) into res;
    else
      f := (a->>'from')::int; if f < 0 then raise exception 'from'; end if;
      if tn not in (7,12,15) then return '[]'::jsonb; end if;
      execute format($q$select coalesce(jsonb_agg(jsonb_build_object('i', i, 'raw', case when i >= %5$s then raw end, 'd', d) order by (i < %5$s), i),'[]'::jsonb)
        from (select raw, %4$s as d, (case when %1$I ~ '^[0-9]+-[0-9]+$' then split_part(%1$I,'-',2)::int end) i from %2$I where %1$I like %3$L) z where i >= %5$s or d is not null$q$,
        col, tbl, tn||'-%', case when dupc='null' then 'null::text' else dupc end, f) into res;
    end if;
    return res;
  when 'yearly' then
    select array_agg(v) into ks from (select jsonb_array_elements_text(a->'keys') v limit 300) z where v ~ '^[0-9]{1,3}-[0-9]{1,7}$';
    return coalesce((select jsonb_agg(jsonb_build_object('lab_key',ly.lab_key,'kind',ly.kind,'year',ly.year,'n',ly.n)) from lab_yearly ly where ly.lab_key = any(ks)),'[]'::jsonb);
  when 'req_orig' then
    fid := a->>'id'; if fid !~ '^[0-9a-f]{16,64}$' then raise exception 'id'; end if;
    return jsonb_build_array(jsonb_build_object('s', request_original(fid)));
  when 'orig_total' then
    fid := a->>'id'; if fid !~ '^r?[0-9a-f]{16,64}$' then raise exception 'id'; end if;
    return jsonb_build_array(jsonb_build_object('t', (select max(c.total)::int from original_cache c where c.id = fid)));
  when 'orig_chunk' then
    fid := a->>'id'; if fid !~ '^r?[0-9a-f]{16,64}$' then raise exception 'id'; end if;
    return jsonb_build_array(jsonb_build_object('b64', (select c.b64 from original_cache c where c.id = fid and c.chunk_no = (a->>'k')::int)));
  when 'fields' then
    return (select jsonb_agg(jsonb_build_object('table_no',r.table_no,'codes',r.codes,'majors',r.majors)) from research_field_index r);
  when 'oa' then
    return (select jsonb_agg(jsonb_build_object('table_no',r.table_no,'ones',r.ones)) from research_oa_index r);
  when 'resolve' then
    return jsonb_build_array(jsonb_build_object('s', request_resolve(a->>'kind', a->>'q')));
  when 'orig_info' then
    fid := a->>'id'; if fid !~ '^r[0-9a-f]{25}$' then raise exception 'id'; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('url',o.url,'source',o.source)) from original_files o where o.id = fid),'[]'::jsonb);
  else raise exception 'op';
  end case;
end $function$;
update public.labs l set duplicate_of = v.keep
from (values
  ('7-18593','7-6797'),
  ('7-17968','7-6907'),
  ('7-17665','7-6898'),
  ('7-18088','7-17760'),
  ('7-18315','7-17912'),
  ('7-17931','7-6908'),
  ('7-18599','7-6824'),
  ('7-17986','7-6832'),
  ('7-18323','7-6861'),
  ('7-18594','7-6804'),
  ('7-17852','7-6842'),
  ('7-17984','7-6896'),
  ('7-18596','7-6799'),
  ('7-18597','7-6830'),
  ('7-18591','7-6815'),
  ('7-18590','7-6853'),
  ('7-18589','7-6814'),
  ('7-18587','7-6844'),
  ('7-10103','7-14875'),
  ('7-10108','7-14872'),
  ('7-10022','7-14876'),
  ('7-10031','7-14874'),
  ('7-10058','7-14873'),
  ('7-10121','7-14871'),
  ('7-10413','7-14901'),
  ('7-10295','7-14899'),
  ('7-10268','7-14898'),
  ('7-14900','7-10238'),
  ('7-10246','7-14897')
) v(dup, keep)
where l.key = v.dup and l.duplicate_of is null;
commit;
select json_build_object('숨긴_중복', (select count(*) from public.labs where key in ('7-18593','7-17968','7-17665','7-18088','7-18315','7-17931','7-18599','7-17986','7-18323','7-18594','7-17852','7-17984','7-18596','7-18597','7-18591','7-18590','7-18589','7-18587','7-10103','7-10108','7-10022','7-10031','7-10058','7-10121','7-10413','7-10295','7-10268','7-14900','7-10246') and duplicate_of is not null),
  '기존목록_중복', (select count(*) from public.labs where duplicate_of is not null and split_part(key,'-',2)::int < 21455 and key like '7-%')) as 결과;
