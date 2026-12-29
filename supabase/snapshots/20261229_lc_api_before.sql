-- 2026-12-29 lc_api 속도 개선 전 정의. 되돌릴 때 이 파일을 그대로 실행한다(권한은 유지됨).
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
