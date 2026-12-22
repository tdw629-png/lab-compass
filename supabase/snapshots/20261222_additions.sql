-- 2026-12-22 추가분 (이미 운영 DB에 반영, 기록용. 비밀값 없음)
-- 1) 교수 186명: lab_import에 넣어 labs 7-25331 ~ 7-25516으로 추가. 확인일이 없는 자료라 note를 '공식 자료 수록 · 현 소속 확인 필요'로 둠
--    되돌리기: delete from labs where key ~ '^7-' and split_part(key,'-',2)::int between 25331 and 25516;
-- 2) KFRI 논문 18건의 빈 DOI 채움: papers 12-309~312, 319~322, 401, 418, 564~567, 627~630
-- 3) 경북대 과제 15건을 교수와 연결: lab_items (7-13369 정우락 12건, 7-13355 박천수·7-13445 이구의·7-12855 조재모 각 1건)
-- 4) 저자 확인된 논문 29건의 보류 해제와 중복 논문(12-25039) 숨김은 web-gpt/reader.js의 LCCHECKED

-- 5) 특허 후보 표 (13:29): 연결된 실적이 없던 연구실 970곳, 2,082건
--    조건: 이공·의약·식품·환경 분야, 발명자 이름과 출원 대학 일치, 2010년 이후, 첫 발명자이거나 2건 이상,
--    같은 대학(캠퍼스 포함)에 동명이인 없음, 전국 동명 교수 6명 이하. 확정 실적이 아니므로 lab_items에 넣지 않음
create table if not exists public.lab_patent_candidates(
  lab_key text not null references public.labs(key) on delete cascade,
  patent_key text not null references public.patents(row_key) on delete cascade,
  basis text not null default '발명자 이름과 출원 대학 일치. 동일인 확인 전', created_at timestamptz not null default now(), primary key(lab_key,patent_key));
alter table public.lab_patent_candidates enable row level security;
revoke all on public.lab_patent_candidates from anon, authenticated;
