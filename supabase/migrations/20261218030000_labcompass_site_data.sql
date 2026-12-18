-- =====================================================================
-- 랩나침반 v2: GPT 사이트(v14)의 실제 데이터를 담는 스키마
--   - labs: 교수·연구실 (사이트 표 7 교수연구실, 11 충북대연구실), 키는 사이트 키 그대로 '7-12706'
--   - papers / patents / projects: 기존 테이블을 넓혀 사이트 자료(row_key)와 Semantic Scholar 캐시를 함께 보관
--   - lab_items: 교수 ↔ 논문·특허·과제·공고 연결 (사이트 links + LCRev.links)
--   - notices: 모집공고 (표 2 기한있는공고, 3 상시와문의), schools: 학교명단 (표 6)
-- 원칙: 브라우저는 읽기만(RLS), 쓰기는 service_role만. 개인 저장(비교함·메모)은 계속 localStorage
-- =====================================================================

-- ---------- labs ----------
create table public.labs (
  key            text primary key,               -- 사이트 키 (예: 7-12706)
  source_table   smallint not null,              -- 7 교수연구실, 11 충북대연구실
  university     text not null,
  name           text not null,                  -- 교수 및 연구자
  department     text,
  lab_name       text,
  research_topic text,
  email          text,                           -- 공개 이메일 (기관 공개 정보)
  phone          text,                           -- 업무 전화 (기관 공개 정보)
  profile_label  text,
  profile_url    text,
  source_label   text,
  source_url     text,
  note           text,                           -- 직위 및 참고 사항
  site_counts    jsonb,                          -- 사이트 표의 논문·특허·과제·보고서 칸 (원자료 그대로)
  site_metrics   jsonb,                          -- 사이트 사전 집계(2022~2026) BOOK.board.metrics
  duplicate_of   text,                           -- 중복 연구실이면 대표 키
  raw            jsonb not null,                 -- 원본 행 전체
  created_at     timestamptz not null default now()
);
create index labs_university_idx on public.labs (university);
create index labs_name_idx on public.labs (name);
create index labs_search_idx on public.labs using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(university,'') || ' ' || coalesce(department,'') || ' ' || coalesce(research_topic,'')));

-- ---------- papers: 사이트 논문 수용 ----------
alter table public.papers drop constraint if exists papers_source_check;
alter table public.papers add constraint papers_source_check check (source in ('semantic_scholar', 'crossref', 'sample', 'labcompass'));
alter table public.papers
  add column if not exists university   text,
  add column if not exists author_name  text,
  add column if not exists doc_id       text,
  add column if not exists source_label text,
  add column if not exists table_no     smallint,
  add column if not exists raw          jsonb;

-- ---------- patents: 사이트 특허 수용 ----------
alter table public.patents alter column author_id drop not null;
alter table public.patents drop constraint if exists patents_source_check;
alter table public.patents add constraint patents_source_check check (source in ('kipris', 'sample', 'labcompass'));
alter table public.patents drop constraint if exists patents_status_check;
alter table public.patents add constraint patents_status_check check (status is null or status in ('출원', '등록', '거절', '소멸'));
alter table public.patents
  add column if not exists row_key      text unique,
  add column if not exists year         integer,
  add column if not exists university   text,
  add column if not exists inventor     text,      -- 교수(표 15) 또는 발명자(표 16)
  add column if not exists applicant    text,
  add column if not exists number_info  text,
  add column if not exists evidence     text,
  add column if not exists url          text,
  add column if not exists table_no     smallint,
  add column if not exists raw          jsonb;
create index if not exists patents_year_idx on public.patents (year);

-- ---------- projects: 사이트 과제·보고서 수용 ----------
alter table public.projects alter column author_id drop not null;
alter table public.projects alter column start_date drop not null;
alter table public.projects alter column end_date drop not null;
alter table public.projects drop constraint if exists projects_check;
alter table public.projects add constraint projects_check check (start_date is null or end_date is null or end_date >= start_date);
alter table public.projects alter column project_type drop not null;
alter table public.projects drop constraint if exists projects_project_type_check;
alter table public.projects add constraint projects_project_type_check check (project_type is null or project_type in ('national', 'industry'));
alter table public.projects drop constraint if exists projects_source_check;
alter table public.projects add constraint projects_source_check check (source in ('ntis', 'sample', 'labcompass'));
alter table public.projects
  add column if not exists row_key      text unique,
  add column if not exists kind         text,      -- 과제 / 보고서
  add column if not exists year         integer,   -- 표 17 연도, 표 18 시작 연도
  add column if not exists end_year     integer,   -- 기간 문자열에서 읽은 종료 연도
  add column if not exists university   text,
  add column if not exists participant  text,
  add column if not exists period_text  text,
  add column if not exists status_note  text,
  add column if not exists url          text,
  add column if not exists table_no     smallint,
  add column if not exists raw          jsonb;
create index if not exists projects_year_idx on public.projects (year);

-- ---------- notices / schools ----------
create table public.notices (
  key         text primary key,
  kind        text not null check (kind in ('deadline', 'rolling')),
  university  text,
  target      text,
  deadline    text,
  status      text,
  lab_name    text,
  professor   text,
  department  text,
  detail      text,
  field       text,
  contact     text,
  title       text,
  posted      text,
  url         text,
  raw         jsonb not null
);

create table public.schools (
  key        text primary key,
  name       text not null,
  campus     text,
  region     text,
  category   text,
  school_type text,
  founding   text,
  phone      text,
  homepage   text,
  address    text,
  code       text,
  raw        jsonb not null
);

-- ---------- lab_items: 교수 ↔ 자료 ----------
create table public.lab_items (
  lab_key    text not null references public.labs(key) on delete cascade,
  item_key   text not null,                       -- 예: 12-36471, 15-1915, 17-5936
  item_table smallint not null,
  kind       text not null check (kind in ('paper', 'patent', 'project', 'notice', 'other')),
  primary key (lab_key, item_key)
);
create index lab_items_item_idx on public.lab_items (item_key);
create index lab_items_kind_idx on public.lab_items (lab_key, kind);

-- ---------- 기간별 실적 (사이트 연구실 기준) ----------
create or replace function public.lab_stats(p_lab_keys text[], p_from_year integer, p_to_year integer)
returns table (lab_key text, paper_count bigint, patent_count bigint, project_count bigint, latest_project_end integer)
language sql stable
set search_path = public
as $$
  select l.key,
    (select count(*) from lab_items li join papers pa on pa.paper_id = li.item_key
      where li.lab_key = l.key and li.kind = 'paper' and pa.year between p_from_year and p_to_year),
    (select count(*) from lab_items li join patents pt on pt.row_key = li.item_key
      where li.lab_key = l.key and li.kind = 'patent' and pt.year between p_from_year and p_to_year),
    (select count(*) from lab_items li join projects pj on pj.row_key = li.item_key
      where li.lab_key = l.key and li.kind = 'project'
        and coalesce(pj.year, pj.end_year) <= p_to_year and coalesce(pj.end_year, pj.year) >= p_from_year),
    (select max(coalesce(pj.end_year, pj.year)) from lab_items li join projects pj on pj.row_key = li.item_key
      where li.lab_key = l.key and li.kind = 'project')
  from labs l
  where l.key = any(p_lab_keys);
$$;

-- 연도별 실적 (꺾은선 차트용)
create or replace view public.lab_yearly with (security_invoker = on) as
select li.lab_key, 'paper'::text as kind, pa.year, count(*) as n
  from lab_items li join papers pa on pa.paper_id = li.item_key where li.kind = 'paper' and pa.year is not null group by 1, 3
union all
select li.lab_key, 'patent', pt.year, count(*)
  from lab_items li join patents pt on pt.row_key = li.item_key where li.kind = 'patent' and pt.year is not null group by 1, 3
union all
select li.lab_key, 'project', pj.year, count(*)
  from lab_items li join projects pj on pj.row_key = li.item_key where li.kind = 'project' and pj.year is not null group by 1, 3;

-- ---------- RLS ----------
alter table public.labs      enable row level security;
alter table public.lab_items enable row level security;
alter table public.notices   enable row level security;
alter table public.schools   enable row level security;
create policy "public read" on public.labs      for select to anon, authenticated using (true);
create policy "public read" on public.lab_items for select to anon, authenticated using (true);
create policy "public read" on public.notices   for select to anon, authenticated using (true);
create policy "public read" on public.schools   for select to anon, authenticated using (true);

-- ---------- 사이트용: 표 하나를 원본 행 배열로 반환 ----------
-- reader.js의 fetchTable(t)가 압축 파일 대신 호출. p_base(사이트 기준 행 수)까지만 돌려주고
-- 추가분(LCRev.append)·수정분(LCRev.edits)은 사이트가 기존 방식대로 합침
create or replace function public.site_rows(p_table integer, p_base integer)
returns jsonb
language plpgsql stable
set search_path = public
as $$
declare
  prefix text := p_table::text || '-';
  result jsonb;
  n integer;
  max_idx integer;
begin
  with src as (
    select key, raw from labs     where p_table in (7, 11)          and key like prefix || '%'
    union all select paper_id, raw from papers where p_table in (12, 13) and paper_id like prefix || '%'
    union all select row_key, raw from patents where p_table in (15, 16) and row_key like prefix || '%'
    union all select row_key, raw from projects where p_table in (17, 18) and row_key like prefix || '%'
    union all select key, raw from notices  where p_table in (2, 3)    and key like prefix || '%'
    union all select key, raw from schools  where p_table = 6           and key like prefix || '%'
  ), rows as (
    select split_part(key, '-', 2)::int as idx, raw from src
  )
  select jsonb_agg(raw order by idx), count(*), max(idx)
    into result, n, max_idx
    from rows where idx < p_base;
  if n is null or n = 0 then
    return null;                                   -- 사이트가 내장 자료로 대체
  end if;
  if max_idx + 1 <> n or n <> p_base then
    raise exception 'site_rows: % 번 표 행 수 불일치 (DB %, 기준 %)', p_table, n, p_base;
  end if;
  return result;
end;
$$;
