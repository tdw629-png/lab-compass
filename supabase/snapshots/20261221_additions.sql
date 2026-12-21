-- 2026-12-21 추가분 (비밀값 없음)

-- 공개 원문 색인 경량화: 공개 원문이 있는 행 번호만 따로 보관
alter table public.research_oa_index add column if not exists ones text;
create or replace function public.oa_index_ones() returns trigger language plpgsql set search_path=public as $$
begin
  new.ones := (select string_agg((i-1)::text, ',' order by i) from generate_series(1,length(new.flags)) i where substr(new.flags,i,1)='1');
  return new;
end $$;
create trigger oa_index_ones before insert or update of flags on public.research_oa_index for each row execute function public.oa_index_ones();

-- 새 연구실 넣기: lab_import에 넣으면 이미 있는 교수는 건너뛰고 labs 끝에 7-번호로 추가
create table if not exists public.lab_import (
  id bigserial primary key,
  university text not null, name text not null, department text, lab_name text,
  research_topic text, email text, source_url text,
  status text, lab_key text, created_at timestamptz default now()
);
alter table public.lab_import enable row level security;
revoke all on public.lab_import from anon, authenticated;
-- import_new_labs(), lab_import_trg(), 트리거 lab_import_auto: 운영 DB 정의 참조

-- 원문 정보 넣기: original_import(item_key, doi, pdf_url, page_url)
--  12·13번 표 논문에 DOI 채움, 공개 PDF 주소는 original_candidates에 등록(원문 받을 때 %PDF 확인)
create table if not exists public.original_import (
  id bigserial primary key, item_key text not null, doi text, pdf_url text, page_url text,
  status text, created_at timestamptz default now());
alter table public.original_import enable row level security;
revoke all on public.original_import from anon, authenticated;
-- import_originals(), original_import_trg(), 트리거 original_import_auto: 운영 DB 정의 참조

-- request_resolve: DOI·PMID가 없는 자료는 'key:표-행'으로, 미리 등록된 원문이 있을 때만 받기 요청
