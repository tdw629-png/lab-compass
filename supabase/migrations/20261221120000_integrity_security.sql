-- 랩나침반 DB 구조·보안 정리 (2026-12-21)
-- Supabase → SQL Editor에 전체를 붙여넣고 Run을 누르세요. 기존 데이터는 지우지 않습니다.
-- 하나라도 실패하면 전체가 취소되도록 한 번에 실행됩니다.
begin;

-- A-1. lab_items: 대상 종류별 연결 열(외래키). item_key는 호환용으로 남김
alter table public.lab_items
  add column if not exists paper_id text references public.papers(paper_id) on delete cascade,
  add column if not exists patent_key text references public.patents(row_key) on delete cascade,
  add column if not exists project_key text references public.projects(row_key) on delete cascade,
  add column if not exists notice_key text references public.notices(key) on delete cascade,
  add column if not exists linked_lab_key text references public.labs(key) on delete cascade,
  add column if not exists research_key text;
update public.lab_items set
  paper_id    = case when item_table in (12,13) then item_key end,
  patent_key  = case when item_table in (15,16) then item_key end,
  project_key = case when item_table in (17,18) then item_key end,
  notice_key  = case when item_table in (2,3) then item_key end,
  linked_lab_key = case when item_table in (7,11) and exists(select 1 from public.labs l where l.key=item_key) then item_key end,
  research_key = case when item_table >= 22 or item_table in (8,9) then item_key end;
create or replace function public.lab_items_fill() returns trigger language plpgsql set search_path=public as $$
begin
  new.paper_id    := case when new.item_table in (12,13) then new.item_key end;
  new.patent_key  := case when new.item_table in (15,16) then new.item_key end;
  new.project_key := case when new.item_table in (17,18) then new.item_key end;
  new.notice_key  := case when new.item_table in (2,3) then new.item_key end;
  new.linked_lab_key := case when new.item_table in (7,11) then new.item_key end;
  new.research_key := case when new.item_table >= 22 or new.item_table in (8,9) then new.item_key end;
  if new.research_key is not null and new.research_key !~ '^[0-9]{1,3}-[0-9]{1,7}$' then raise exception 'lab_items: 잘못된 자료 번호 %', new.item_key; end if;
  return new;
end $$;
drop trigger if exists lab_items_fill on public.lab_items;
create trigger lab_items_fill before insert or update of item_key, item_table on public.lab_items for each row execute function public.lab_items_fill();

-- A-2. labs.duplicate_of: 없는 연구실·자기 자신을 가리키지 못하게
alter table public.labs drop constraint if exists labs_duplicate_of_fkey;
alter table public.labs add constraint labs_duplicate_of_fkey foreign key (duplicate_of) references public.labs(key) on delete set null;
alter table public.labs drop constraint if exists labs_duplicate_not_self;
alter table public.labs add constraint labs_duplicate_not_self check (duplicate_of is null or duplicate_of <> key);

-- A-3. 학교 연결: labs·notices.school_key → schools.key (이름이 같은 본교 우선)
alter table public.labs add column if not exists school_key text references public.schools(key) on delete set null;
alter table public.notices add column if not exists school_key text references public.schools(key) on delete set null;
create or replace function public.school_key_of(u text) returns text language sql stable set search_path=public as $$
  select key from schools where name = trim(u) order by (campus in ('본교','본캠퍼스')) desc, key limit 1 $$;
update public.labs set school_key = public.school_key_of(university) where school_key is null;
update public.notices set school_key = public.school_key_of(university) where school_key is null;
create or replace function public.fill_school_key() returns trigger language plpgsql set search_path=public as $$
begin if new.school_key is null or (tg_op='UPDATE' and new.university is distinct from old.university) then new.school_key := school_key_of(new.university); end if; return new; end $$;
drop trigger if exists labs_school_key on public.labs;
create trigger labs_school_key before insert or update of university on public.labs for each row execute function public.fill_school_key();
drop trigger if exists notices_school_key on public.notices;
create trigger notices_school_key before insert or update of university on public.notices for each row execute function public.fill_school_key();

-- A-4. professors ↔ labs: 같은 학교·같은 한글 이름이 정확히 1명일 때만 연결 (동명이인은 비워 둠)
alter table public.professors add column if not exists lab_key text references public.labs(key) on delete set null;
update public.professors p set lab_key = m.key from (
  select p2.author_id, min(l.key) key, count(*) n from public.professors p2
  join public.labs l on l.duplicate_of is null and replace(l.name,' ','') = replace(coalesce(p2.name_ko,''),' ','') and position(l.university in coalesce(p2.affiliation,''))>0
  group by p2.author_id) m where p.author_id = m.author_id and m.n = 1;

-- A-5. notices.deadline_at: 문자 마감일에서 날짜만 뽑은 날짜형 열
alter table public.notices add column if not exists deadline_at date;
create or replace function public.parse_deadline(t text) returns date language plpgsql immutable as $$
declare m text[];
begin
  m := regexp_match(coalesce(t,''), '(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})');
  if m is null then return null; end if;
  return make_date(m[1]::int, m[2]::int, m[3]::int);
exception when others then return null; end $$;
update public.notices set deadline_at = public.parse_deadline(deadline);
create or replace function public.notices_deadline_fill() returns trigger language plpgsql set search_path=public as $$
begin new.deadline_at := parse_deadline(new.deadline); return new; end $$;
drop trigger if exists notices_deadline_fill on public.notices;
create trigger notices_deadline_fill before insert or update of deadline on public.notices for each row execute function public.notices_deadline_fill();
create index if not exists notices_deadline_at_idx on public.notices(deadline_at);

-- B-1. ai_results: 모델·프롬프트 버전별 보관
alter table public.ai_results add column if not exists prompt_version text not null default 'v1';
update public.ai_results set model = 'unknown' where model is null;
alter table public.ai_results alter column model set not null;
alter table public.ai_results drop constraint if exists ai_results_pkey;
alter table public.ai_results add primary key (paper_id, kind, lang, model, prompt_version);

-- B-2. AI 호출 제한: IP당 1시간 20회, 하루 전체 300회
create table if not exists public.ai_usage (id bigserial primary key, ip text not null, kind text, at timestamptz not null default now());
create index if not exists ai_usage_ip_at on public.ai_usage(ip, at);
create index if not exists ai_usage_at on public.ai_usage(at);
alter table public.ai_usage enable row level security;
create or replace function public.ai_allow(p_ip text, p_kind text) returns text language plpgsql security definer set search_path=public as $$
begin
  delete from ai_usage where at < now() - interval '2 days';
  if (select count(*) from ai_usage where at > now() - interval '1 day') >= 300 then return 'daily'; end if;
  if (select count(*) from ai_usage where ip = p_ip and at > now() - interval '1 hour') >= 20 then return 'ip'; end if;
  insert into ai_usage(ip, kind) values (left(coalesce(p_ip,'?'),64), left(p_kind,20));
  return 'ok';
end $$;

-- B-3. 공개 키(anon)·로그인 키의 표 직접 권한 회수. 공개 사이트는 lc_api(정해진 조회)로만 읽음
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
grant execute on function public.lc_api(text, jsonb) to anon, authenticated;
grant execute on function public.lab_import_bulk(text, jsonb) to anon;

commit;

-- 결과 확인 (Run 뒤 아래 표가 나오면 성공)
select json_build_object(
 'lab_items_연결됨', (select count(*) from public.lab_items where num_nonnulls(paper_id,patent_key,project_key,notice_key,linked_lab_key,research_key)=1)||' / '||(select count(*) from public.lab_items),
 'labs_학교연결', (select count(*) filter (where school_key is not null)||' / '||count(*) from public.labs),
 'notices_학교연결', (select count(*) filter (where school_key is not null)||' / '||count(*) from public.notices),
 'notices_마감날짜', (select count(*) filter (where deadline_at is not null)||' / '||count(*) filter (where deadline is not null) from public.notices),
 'professors_연결', (select count(*) filter (where lab_key is not null)||' / '||count(*) from public.professors)
) as 결과;
