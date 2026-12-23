-- 랩나침반: 학교 연결 보완, 연결 열 색인, 함수 보안 설정 (2026-12-21)
-- 기존 데이터를 지우지 않습니다.
begin;
-- 1) 학교 이름에 캠퍼스가 붙은 경우: '가야대학교' → '가야대학교(김해)' 본교로 연결
--    여러 캠퍼스가 모두 본교로 되어 있는 곳(한국폴리텍대학 등)은 어느 캠퍼스인지 알 수 없어 연결하지 않음
create or replace function public.school_key_of(u text) returns text
language sql stable set search_path = public as $$
  select coalesce(
    (select key from schools where name = trim(u) order by (campus in ('본교','본캠퍼스')) desc, key limit 1),
    (select max(key) from schools where name like trim(u) || '(%' and campus in ('본교','본캠퍼스')
       having count(*) = 1)
  ) $$;
update public.labs set school_key = public.school_key_of(university) where school_key is null and public.school_key_of(university) is not null;
update public.notices set school_key = public.school_key_of(raw->>0) where school_key is null and public.school_key_of(raw->>0) is not null;

-- 2) 연결 열 색인 (연구실·자료 연결 조회와 삭제 시 속도)
create index if not exists lab_items_paper_id_idx on public.lab_items(paper_id);
create index if not exists lab_items_patent_key_idx on public.lab_items(patent_key);
create index if not exists lab_items_project_key_idx on public.lab_items(project_key);
create index if not exists lab_items_notice_key_idx on public.lab_items(notice_key);
create index if not exists lab_items_linked_lab_key_idx on public.lab_items(linked_lab_key);
create index if not exists labs_duplicate_of_idx on public.labs(duplicate_of);
create index if not exists labs_school_key_idx on public.labs(school_key);
create index if not exists notices_school_key_idx on public.notices(school_key);
create index if not exists professors_lab_key_idx on public.professors(lab_key);

-- 3) 함수 검색 경로 고정 (다른 스키마의 같은 이름 객체로 바꿔치기 방지)
alter function public.kw_field(text) set search_path = public;
alter function public.parse_deadline(text) set search_path = public;
commit;

select json_build_object(
  'labs_학교연결', (select count(school_key)||' / '||count(*) from public.labs where duplicate_of is null),
  'labs_미연결', (select json_object_agg(university, n) from (select university, count(*) n from public.labs where school_key is null and duplicate_of is null group by 1) s),
  'notices_학교연결', (select count(school_key)||' / '||count(*) from public.notices)
) as 결과;
