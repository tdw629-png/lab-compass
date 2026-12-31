-- DB 함수 시험. 마이그레이션을 적용한 "시험용" DB에서 실행: psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f rag/search/db.test.sql
-- 모두 되돌리므로(rollback) 자료가 남지 않음
begin;
create function pg_temp.v(a float, b float) returns text language sql as $$ select '[' || a || ',' || b || repeat(',0', 766) || ']' $$;
create function pg_temp.c(id text, doc text, acc text, t text) returns jsonb language sql as $$ select jsonb_build_object('id', id, 'doc_id', doc, 'doc_title', doc, 'section', id, 'content', t, 'embedding_text', t, 'access', acc, 'status', 'verified', 'version', '1.0.0', 'sources', '[{"file":"README.md"}]'::jsonb) $$;
do $$
declare all_rows jsonb; r jsonb; ids text[];
begin
  all_rows := jsonb_build_array(pg_temp.c('A#1','A','public','a1'), pg_temp.c('A#2','A','public','a2'), pg_temp.c('B#1','B','public','b1'), pg_temp.c('C#1','C','public','c1'), pg_temp.c('D#1','D','public','d1'), pg_temp.c('O#1','O','admin','o1'));
  r := public.rag_load(all_rows);
  assert (r ->> 'total')::int = 6 and (r ->> 'pending')::int = 6, '넣기';
  perform public.rag_save((select jsonb_agg(jsonb_build_object('id', p.id, 'text_hash', p.text_hash, 'embedding', case p.id when 'A#1' then pg_temp.v(1,0) when 'A#2' then pg_temp.v(1,0.1) when 'B#1' then pg_temp.v(1,0.5) when 'C#1' then pg_temp.v(1,1) when 'D#1' then pg_temp.v(0,1) else pg_temp.v(1,0) end)) from public.rag_pending(100) p), 'm');
  assert public.rag_size('m') = 6 and public.rag_size('다른 모델') = 0, '저장';
  select array_agg(m.id order by m.score desc) into ids from public.rag_match(pg_temp.v(1,0), 'm', array['public'], 0.1, 3) m;
  assert ids = array['A#1','B#1','C#1'], '문서마다 하나씩 상위 3개, 관리자 제외: ' || ids::text;
  assert exists (select 1 from public.rag_match(pg_temp.v(1,0), 'm', array['public','admin'], 0.1, 3) where doc_id = 'O'), '관리자 포함';
  assert not exists (select 1 from public.rag_match(pg_temp.v(-1,0), 'm', array['public'], 0.1, 3)), '결과 없음';
  assert not exists (select 1 from public.rag_match(pg_temp.v(1,0), '다른 모델', array['public'], -1, 3)), '모델이 다르면 비교하지 않음';
  r := public.rag_load(jsonb_build_array(pg_temp.c('A#1','A','public','a1'), pg_temp.c('B#1','B','public','바뀐 글')));
  assert (r ->> 'total')::int = 2 and (r ->> 'removed')::int = 4 and (r ->> 'pending')::int = 1, '바뀐 것만 다시 임베딩';
  assert public.rag_save('[{"id":"B#1","text_hash":"옛날 값","embedding":"[0]"}]', 'm') = 0, '글이 바뀌면 저장하지 않음';
  begin perform public.rag_match('[1,2,3]', 'm', array['public'], 0, 3); assert false, '차원 검사 없음'; exception when data_exception then null; end;
  begin perform public.rag_load('[]'); assert false, '빈 목록을 받음'; exception when raise_exception then null; end;
  for i in 1..30 loop assert public.rag_allow('x') = 'ok', '한도 전'; end loop;
  assert public.rag_allow('x') = 'minute', '한도 초과';
  assert not has_table_privilege('anon', 'public.rag_chunks', 'select') and not has_function_privilege('anon', 'public.rag_match(text,text,text[],double precision,integer)', 'execute') and not has_function_privilege('authenticated', 'public.rag_load(jsonb)', 'execute'), '공개 키 권한';
end $$;
select 'DB 시험 통과' as result;
rollback;
