-- =====================================================================
-- 랩나침반 (LabCompass) Supabase 스키마 초안
-- 기준: Day 03 PRD 활동지 (FR-01~05, 7 데이터와 기술)
-- 원칙
--   1) 공개 실적 데이터(교수·논문·특허·과제)와 AI 결과는 Supabase에 캐시
--   2) 이용자 개인정보(비교함·메모·메일 초안 입력값)는 저장하지 않음 → 계속 localStorage
--   3) 쓰기는 Edge Function(service_role)만, 브라우저(anon)는 읽기만
-- =====================================================================

-- ---------------------------------------------------------------
-- 1. 교수(저자)  — Semantic Scholar /graph/v1/author/search
-- ---------------------------------------------------------------
create table public.professors (
  author_id        text primary key,               -- Semantic Scholar authorId (예시 데이터는 'sample-001' 형식)
  name             text not null,
  name_ko          text,                           -- 한글 이름 (예시 데이터·수동 입력)
  affiliation      text,                           -- 소속 대학·학과 (동명이인 구분용)
  homepage_url     text,
  paper_count      integer not null default 0,
  citation_count   integer not null default 0,
  h_index          integer not null default 0,
  source           text not null default 'semantic_scholar'
                   check (source in ('semantic_scholar', 'sample')),
  is_sample        boolean not null default false, -- 예시 데이터 여부 (API 실패 시 대체용)
  fetched_at       timestamptz not null default now(),  -- 마지막으로 API에서 가져온 시각
  created_at       timestamptz not null default now()
);
create index professors_name_idx on public.professors using gin (to_tsvector('simple', name));

-- ---------------------------------------------------------------
-- 2. 논문 — Semantic Scholar /author/{id}/papers, 초록 없으면 Crossref
-- ---------------------------------------------------------------
create table public.papers (
  paper_id         text primary key,               -- Semantic Scholar paperId
  title            text not null,
  year             integer,
  venue            text,                           -- 학술지·학회
  citation_count   integer not null default 0,
  doi              text,
  url              text,                           -- 원문 링크
  abstract         text,                           -- 영어 초록
  abstract_source  text check (abstract_source in ('semantic_scholar', 'crossref', 'sample')),
  fields_of_study  text[],                         -- 키워드 타임라인 재료
  source           text not null default 'semantic_scholar'
                   check (source in ('semantic_scholar', 'crossref', 'sample')),
  is_sample        boolean not null default false,
  fetched_at       timestamptz not null default now()
);
create index papers_year_idx on public.papers (year);
create index papers_doi_idx  on public.papers (doi);

-- 교수 ↔ 논문 (공저 논문은 여러 교수에 연결)
create table public.professor_papers (
  author_id  text not null references public.professors(author_id) on delete cascade,
  paper_id   text not null references public.papers(paper_id)       on delete cascade,
  primary key (author_id, paper_id)
);
create index professor_papers_paper_idx on public.professor_papers (paper_id);

-- ---------------------------------------------------------------
-- 3. 특허 — 이번 MVP는 예시 데이터 + KIPRIS 바로가기 (API 키 필요)
-- ---------------------------------------------------------------
create table public.patents (
  id               bigint generated always as identity primary key,
  author_id        text not null references public.professors(author_id) on delete cascade,
  title            text not null,
  application_no   text,                           -- 출원번호
  application_date date,
  status           text check (status in ('출원', '등록', '거절', '소멸')),
  kipris_url       text,                           -- 공식 사이트 바로가기
  source           text not null default 'sample' check (source in ('kipris', 'sample')),
  is_sample        boolean not null default true,
  created_at       timestamptz not null default now()
);
create index patents_author_idx on public.patents (author_id, application_date);

-- ---------------------------------------------------------------
-- 4. 과제 — 이번 MVP는 예시 데이터 + NTIS 바로가기 (API 키 필요)
-- ---------------------------------------------------------------
create table public.projects (
  id               bigint generated always as identity primary key,
  author_id        text not null references public.professors(author_id) on delete cascade,
  title            text not null,
  agency           text,                           -- 지원 기관
  project_type     text not null check (project_type in ('national', 'industry')),  -- 도넛 차트: 국가·산학
  start_date       date not null,
  end_date         date not null,                  -- 간트 막대, "가장 늦은 과제 종료 연도"
  budget_krw       bigint,
  ntis_url         text,
  source           text not null default 'sample' check (source in ('ntis', 'sample')),
  is_sample        boolean not null default true,
  created_at       timestamptz not null default now(),
  check (end_date >= start_date)
);
create index projects_author_idx on public.projects (author_id, end_date);

-- ---------------------------------------------------------------
-- 5. AI 결과 캐시 — "같은 논문의 요약·번역·사전 지식은 저장해 두고 바로 보여 준다" (비기능 성능)
--    ※ 실시간 질문 답변·컨택 메일 초안은 저장하지 않음 (보안 요구사항)
-- ---------------------------------------------------------------
create table public.ai_results (
  paper_id     text not null references public.papers(paper_id) on delete cascade,
  kind         text not null check (kind in ('summary', 'translation', 'prerequisites', 'glossary')),
  lang         text not null default 'ko',
  content      jsonb not null,
  -- summary       : {"what": "...", "how": "...", "found": "..."}
  -- translation   : [{"idx": 1, "en": "...", "ko": "..."}, ...]   (원문 문장 수 = 항목 수)
  -- prerequisites : [{"term": "...", "explain": "..."}, ...]      (3~5개)
  -- glossary      : [{"term": "...", "explain": "..."}, ...]      (말풍선용 전문 용어)
  model        text,                               -- 생성 모델 (Lovable AI)
  created_at   timestamptz not null default now(),
  primary key (paper_id, kind, lang)
);

-- ---------------------------------------------------------------
-- 6. 기간별 실적 집계 함수 — 상세 페이지 실적 카드·비교 표·레이더 차트 공통 사용
--    AI가 숫자를 만들지 않도록 숫자는 전부 이 함수로 계산
-- ---------------------------------------------------------------
create or replace function public.professor_stats(
  p_author_ids text[],
  p_from_year  integer,
  p_to_year    integer
)
returns table (
  author_id            text,
  paper_count          bigint,
  citation_sum         bigint,
  patent_count         bigint,
  active_project_count bigint,
  latest_project_end   integer
)
language sql stable
set search_path = public
as $$
  select
    p.author_id,
    (select count(*) from professor_papers pp join papers pa using (paper_id)
      where pp.author_id = p.author_id and pa.year between p_from_year and p_to_year),
    (select coalesce(sum(pa.citation_count), 0) from professor_papers pp join papers pa using (paper_id)
      where pp.author_id = p.author_id and pa.year between p_from_year and p_to_year),
    (select count(*) from patents pt
      where pt.author_id = p.author_id
        and extract(year from pt.application_date) between p_from_year and p_to_year),
    (select count(*) from projects pj
      where pj.author_id = p.author_id
        and pj.start_date <= make_date(p_to_year, 12, 31)
        and pj.end_date   >= make_date(p_from_year, 1, 1)),
    (select max(extract(year from pj.end_date))::int from projects pj
      where pj.author_id = p.author_id)
  from professors p
  where p.author_id = any(p_author_ids);
$$;

-- 연도별 논문 수 (막대 차트·꺾은선 차트)
create or replace view public.professor_papers_by_year
with (security_invoker = on) as
select pp.author_id, pa.year, count(*) as paper_count
from professor_papers pp
join papers pa using (paper_id)
where pa.year is not null
group by pp.author_id, pa.year;

-- ---------------------------------------------------------------
-- 7. RLS — 브라우저(anon)는 읽기만, 쓰기는 Edge Function의 service_role만
-- ---------------------------------------------------------------
alter table public.professors       enable row level security;
alter table public.papers           enable row level security;
alter table public.professor_papers enable row level security;
alter table public.patents          enable row level security;
alter table public.projects         enable row level security;
alter table public.ai_results       enable row level security;

create policy "public read" on public.professors       for select to anon, authenticated using (true);
create policy "public read" on public.papers           for select to anon, authenticated using (true);
create policy "public read" on public.professor_papers for select to anon, authenticated using (true);
create policy "public read" on public.patents          for select to anon, authenticated using (true);
create policy "public read" on public.projects         for select to anon, authenticated using (true);
create policy "public read" on public.ai_results       for select to anon, authenticated using (true);
-- insert/update/delete 정책 없음 → service_role(Edge Function)만 쓰기 가능
