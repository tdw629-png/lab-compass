-- 2026-12-18 랩나침반 추가 DB 구조 스냅샷 (Supabase에 적용된 상태에서 추출)
-- 연구 성과 원자료(research_*), 웹 수집 기록(lab_enrichment 등), 원문 보기(original_*), ChatGPT 가져오기(chatgpt_*), 분야·공개 원문 색인
-- 주의: app_secrets 테이블(원문 받기 함수용 내부 비밀값)은 값 없이 존재만 함. pg_net 확장 사용.
-- table chatgpt_import (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.chatgpt_import (
  id bigint not null,
  kind text,
  target text,
  field text,
  value text,
  source_url text,
  imported_at timestamp with time zone not null,
  status text,
  processed_at timestamp with time zone
);

-- table enrich_log (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.enrich_log (
  kind text not null,
  target text not null,
  http_status integer,
  note text,
  checked_at timestamp with time zone not null
);

-- table lab_enrichment (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.lab_enrichment (
  lab_key text not null,
  field text not null,
  value text not null,
  source_url text,
  method text not null,
  fetched_at timestamp with time zone not null
);

-- table lab_fields (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.lab_fields (
  lab_key text not null,
  code text not null,
  grp integer
);

-- table original_cache (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.original_cache (
  id text not null,
  chunk_no integer not null,
  total integer not null,
  b64 text not null,
  created_at timestamp with time zone not null,
  accessed_at timestamp with time zone not null
);

-- table original_candidates (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.original_candidates (
  kind text not null,
  ident text not null,
  url text not null,
  source text,
  oa_status text,
  license text,
  checked_at timestamp with time zone not null
);

-- table original_files (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.original_files (
  id text not null,
  url text not null,
  size bigint not null,
  sha256 text not null,
  ext text not null,
  kind text,
  ident text,
  source text,
  found_at timestamp with time zone,
  oa_status text,
  license text
);

-- table paper_metrics (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.paper_metrics (
  doi text not null,
  openalex_id text,
  title text,
  cited_by integer,
  fetched_at timestamp with time zone not null
);

-- table patent_status (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.patent_status (
  patent_id text not null,
  status text,
  events text,
  source_url text,
  fetched_at timestamp with time zone not null
);

-- table research_candidates (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_candidates (
  openalex_author_id text not null,
  university text not null,
  name text not null,
  orcid text,
  works_count integer,
  cited_by integer,
  topics text,
  institution text,
  fetched_at timestamp with time zone not null
);

-- table research_chunks (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_chunks (
  table_no smallint not null,
  chunk_no integer not null,
  row_from integer not null,
  row_count integer not null,
  rows jsonb not null
);

-- table research_field_index (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_field_index (
  table_no smallint not null,
  codes text not null,
  majors text,
  basis text,
  updated_at timestamp with time zone not null
);

-- table research_oa_index (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_oa_index (
  table_no smallint not null,
  flags text not null,
  updated_at timestamp with time zone not null
);

-- table research_row_ids (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_row_ids (
  row_key text not null,
  doi text,
  pmid text
);

-- table research_tables (columns only; RLS on, "public read" select policy except enrich_log, chatgpt_import, app_secrets)
create table if not exists public.research_tables (
  table_no smallint not null,
  name text not null,
  source text,
  headers jsonb not null,
  row_count integer not null,
  chunk_size integer not null
);

CREATE OR REPLACE FUNCTION public.apply_lab_enrichment(keys text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int := 0; r record; di int; ti int; ei int;
begin
  for r in select l.key, l.raw, l.source_table,
      (select value from lab_enrichment e where e.lab_key=l.key and e.field='research_topic') t,
      (select value from lab_enrichment e where e.lab_key=l.key and e.field='email') em,
      (select value from lab_enrichment e where e.lab_key=l.key and e.field='department') d
    from labs l where l.key = any(keys) loop
    if split_part(r.key,'-',1)='11' then di:=1; ti:=4; ei:=null; else di:=2; ti:=4; ei:=5; end if;
    update labs set
      research_topic = case when coalesce(trim(research_topic),'')='' and r.t is not null then r.t else research_topic end,
      email = case when ei is not null and coalesce(trim(email),'')='' and r.em is not null then r.em else email end,
      department = case when coalesce(trim(department),'')='' and r.d is not null then r.d else department end,
      raw = (select jsonb_agg(case
               when i-1=ti and coalesce(trim(v #>> '{}'),'')='' and r.t is not null then to_jsonb(r.t)
               when ei is not null and i-1=ei and coalesce(trim(v #>> '{}'),'')='' and r.em is not null then to_jsonb(r.em)
               when i-1=di and coalesce(trim(v #>> '{}'),'')='' and r.d is not null then to_jsonb(r.d)
               else v end order by i)
             from jsonb_array_elements(raw) with ordinality a(v,i))
    where key = r.key;
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.build_linked_field_index()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t int; n int; done int := 0;
begin
  foreach t in array array[12,13,15,16,17,18] loop
    select coalesce(max(split_part(item_key,'-',2)::int), -1) + 1 into n from (
      select paper_id item_key from papers where paper_id ~ ('^' || t || '-[0-9]+$')
      union all select row_key from patents where row_key ~ ('^' || t || '-[0-9]+$')
      union all select row_key from projects where row_key ~ ('^' || t || '-[0-9]+$')) x;
    insert into research_field_index(table_no, codes, majors, basis, updated_at)
    select t,
      string_agg(coalesce(m.code, '-'), '' order by g.j),
      string_agg(coalesce(lpad(upper(to_hex(m.grp)), 2, '0'), '--'), '' order by g.j),
      '교수 연구실 분야', now()
    from generate_series(0, n - 1) g(j)
    left join lateral (
      select f.code, f.grp from lab_items li join lab_fields f on f.lab_key = li.lab_key
      where li.item_key = t || '-' || g.j order by li.lab_key limit 1) m on true
    on conflict (table_no) do update set codes = excluded.codes, majors = excluded.majors, basis = excluded.basis, updated_at = now();
    done := done + 1;
  end loop;
  return done;
end $function$
;

CREATE OR REPLACE FUNCTION public.build_oa_index()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare done int := 0; r record;
begin
  for r in select f.table_no, length(f.codes) n from research_field_index f
           where f.table_no in (select distinct split_part(row_key,'-',1)::int from research_row_ids) loop
    insert into research_oa_index(table_no, flags, updated_at)
    select r.table_no, string_agg(case when x.has then '1' when x.checked then '0' else '-' end, '' order by g.j), now()
    from generate_series(0, r.n - 1) g(j)
    left join research_row_ids i on i.row_key = r.table_no || '-' || g.j
    left join lateral (
      select exists (select 1 from original_candidates c where c.kind = 'paper' and c.ident = coalesce(i.doi, 'pmid:' || i.pmid)) has,
             exists (select 1 from enrich_log l where l.kind = 'oa' and l.target = coalesce(i.doi, 'pmid:' || i.pmid)) checked
      where i.row_key is not null) x on true
    on conflict (table_no) do update set flags = excluded.flags, updated_at = now();
    done := done + 1;
  end loop;
  return done;
end $function$
;

CREATE OR REPLACE FUNCTION public.chatgpt_targets(n integer DEFAULT 200, skip integer DEFAULT 0)
 RETURNS TABLE(kind text, target text, university text, name text, what_to_find text, hint_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  (select 'lab', l.key, l.university, l.name,
     concat_ws(', ',
       case when coalesce(trim(l.research_topic),'')='' then 'research_topic' end,
       case when coalesce(trim(l.email),'')='' and l.source_table=7 then 'email' end,
       case when coalesce(trim(l.department),'')='' then 'department' end),
     coalesce(nullif(l.profile_url,''), l.source_url)
   from labs l
   where l.duplicate_of is null
     and (coalesce(trim(l.research_topic),'')='' or (coalesce(trim(l.email),'')='' and l.source_table=7) or coalesce(trim(l.department),'')='')
     and not exists (select 1 from lab_enrichment e where e.lab_key=l.key)
   order by l.university, l.name)
  union all
  (select 'patent', x.pid, x.university, x.title, 'status', 'https://patents.google.com/patent/'||x.pid||'/ko'
   from (select distinct on (substring(p.url from 'patent/([A-Z]{2}[0-9A-Z]+)')) substring(p.url from 'patent/([A-Z]{2}[0-9A-Z]+)') pid, p.university, p.title
         from patents p where p.url ~ 'patents\.google\.com/patent/[A-Z]{2}') x
   where not exists (select 1 from patent_status s where s.patent_id=x.pid))
  union all
  (select 'citation', d.doi, null, null, 'cited_by', 'https://doi.org/'||d.doi
   from (select distinct lower(substring(coalesce(p.raw->>5,'') from '(10\.\d{4,9}/[^\s,;|]+)')) doi from papers p
         where (p.paper_id like '12-%' or p.paper_id like '13-%')) d
   where d.doi is not null and not exists (select 1 from paper_metrics m where m.doi=d.doi))
  union all
  (select 'researcher', s.name, s.name, null, 'name, topics (교수·연구자 추가)', s.homepage
   from (select distinct on (name) name, homepage from schools where school_type in ('대학교','교육대학','산업대학','기술대학') and name !~ '\(') s
   where (select count(*) from labs l where l.university=s.name and l.duplicate_of is null) < 10)
  offset skip limit n
$function$
;

CREATE OR REPLACE FUNCTION public.enrich_doi_targets(n integer)
 RETURNS TABLE(doi text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select distinct lower(substring(coalesce(p.raw->>5, p.raw->>4, '') from '(10\.\d{4,9}/[^\s,;|]+)')) d
  from papers p
  where (p.paper_id like '12-%' or p.paper_id like '13-%')
    and substring(coalesce(p.raw->>5, p.raw->>4, '') from '(10\.\d{4,9}/[^\s,;|]+)') is not null
    and not exists (select 1 from paper_metrics m where m.doi = lower(substring(coalesce(p.raw->>5, p.raw->>4, '') from '(10\.\d{4,9}/[^\s,;|]+)')))
    and not exists (select 1 from enrich_log g where g.kind='doi' and g.target = lower(substring(coalesce(p.raw->>5, p.raw->>4, '') from '(10\.\d{4,9}/[^\s,;|]+)')))
  limit n
$function$
;

CREATE OR REPLACE FUNCTION public.enrich_lab_targets(n integer)
 RETURNS TABLE(u text, labs jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with m as (
    select l.key, l.name, coalesce(nullif(l.profile_url,''), l.source_url) u,
      coalesce(trim(l.research_topic),'')='' and not exists(select 1 from lab_enrichment e where e.lab_key=l.key and e.field='research_topic') need_topic,
      coalesce(trim(l.email),'')='' and not exists(select 1 from lab_enrichment e where e.lab_key=l.key and e.field='email') need_email,
      coalesce(trim(l.department),'')='' and not exists(select 1 from lab_enrichment e where e.lab_key=l.key and e.field='department') need_dept
    from labs l where l.duplicate_of is null)
  select m.u, jsonb_agg(jsonb_build_object('key',m.key,'name',m.name,'t',m.need_topic,'e',m.need_email,'d',m.need_dept))
  from m where (m.need_topic or m.need_email or m.need_dept) and m.u ~* '^https?://' and m.u !~* '\.pdf'
    and not exists (select 1 from enrich_log g where g.kind='page' and g.target=m.u)
  group by m.u order by m.u limit n
$function$
;

CREATE OR REPLACE FUNCTION public.enrich_lab_targets_p(n integer, parts integer, part integer)
 RETURNS TABLE(u text, labs jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select t.u, t.labs from public.enrich_lab_targets(100000) t
  where abs(hashtext(t.u)) % greatest(parts,1) = part limit n
$function$
;

CREATE OR REPLACE FUNCTION public.enrich_patent_targets(n integer, parts integer, part integer)
 RETURNS TABLE(pid text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select distinct substring(p.url from 'patents\.google\.com/patent/([A-Z]{2}[0-9A-Z]+)') pid
  from patents p
  where p.url ~ 'patents\.google\.com/patent/[A-Z]{2}[0-9A-Z]+'
    and abs(hashtext(substring(p.url from 'patents\.google\.com/patent/([A-Z]{2}[0-9A-Z]+)'))) % greatest(parts,1) = part
    and not exists (select 1 from enrich_log g where g.kind='patent' and g.target = substring(p.url from 'patents\.google\.com/patent/([A-Z]{2}[0-9A-Z]+)'))
  limit n
$function$
;

CREATE OR REPLACE FUNCTION public.fill_field_gaps()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t int; c text; done int := 0;
begin
  foreach t in array array[15,16,17,18] loop
    select string_agg(case when substr(i.codes, g.j + 1, 1) = '-' then kw_field(coalesce(x.title, '')) else substr(i.codes, g.j + 1, 1) end, '' order by g.j)
      into c
    from research_field_index i
    cross join generate_series(0, length(i.codes) - 1) g(j)
    left join lateral (
      select title from patents where row_key = t || '-' || g.j
      union all select title from projects where row_key = t || '-' || g.j limit 1) x on true
    where i.table_no = t;
    update research_field_index set codes = c, basis = '교수 연구실 분야 + 제목 핵심어', updated_at = now() where table_no = t and c is not null;
    done := done + 1;
  end loop;
  return done;
end $function$
;

CREATE OR REPLACE FUNCTION public.import_chatgpt()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; ok int := 0; bad int := 0; keys text[] := '{}'; v text; f text; k text;
begin
  for r in select * from chatgpt_import where status is null order by id loop
    k := lower(trim(coalesce(r.kind,''))); f := lower(trim(coalesce(r.field,''))); v := trim(coalesce(r.value,''));
    begin
      if v = '' then raise exception '값 없음'; end if;
      if coalesce(r.source_url,'') !~* '^https?://' then raise exception '출처 주소 없음'; end if;
      if k = 'lab' then
        if not exists (select 1 from labs where key = trim(r.target)) then raise exception '없는 연구실 키'; end if;
        if f not in ('research_topic','email','department') then raise exception '필드 오류'; end if;
        if f = 'email' and v !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception '이메일 형식 오류'; end if;
        if length(v) > (case f when 'research_topic' then 300 else 100 end) then raise exception '값이 너무 김'; end if;
        insert into lab_enrichment(lab_key, field, value, source_url, method)
          values (trim(r.target), f, case when f='email' then lower(v) else v end, r.source_url, 'chatgpt')
          on conflict (lab_key, field) do update set value = excluded.value, source_url = excluded.source_url, method = excluded.method, fetched_at = now();
        keys := array_append(keys, trim(r.target));
      elsif k = 'patent' then
        if trim(r.target) !~ '^[A-Z]{2}[0-9A-Z]+$' then raise exception '특허 번호 형식 오류'; end if;
        insert into patent_status(patent_id, status, events, source_url)
          values (trim(r.target), case when f='status' then left(v,100) end, case when f='events' then left(v,2000) end, r.source_url)
          on conflict (patent_id) do update set
            status = coalesce(case when f='status' then left(v,100) end, patent_status.status),
            events = coalesce(case when f='events' then left(v,2000) end, patent_status.events),
            source_url = excluded.source_url, fetched_at = now();
      elsif k = 'citation' then
        if f <> 'cited_by' or v !~ '^\d+$' then raise exception '인용 수는 숫자'; end if;
        insert into paper_metrics(doi, cited_by) values (lower(trim(r.target)), v::int)
          on conflict (doi) do update set cited_by = excluded.cited_by, fetched_at = now();
      elsif k = 'researcher' then
        if f not in ('name','name, topics') and f !~ '^name' then raise exception '필드 오류'; end if;
        insert into research_candidates(openalex_author_id, university, name, topics, institution)
          values ('chatgpt-' || md5(trim(r.target) || '|' || split_part(v, '|', 1)), trim(r.target), left(trim(split_part(v, '|', 1)),120),
                  nullif(left(trim(split_part(v, '|', 2)),300),''), r.source_url)
          on conflict (openalex_author_id) do update set topics = excluded.topics, institution = excluded.institution, fetched_at = now();
      else raise exception '종류 오류(lab/patent/citation/researcher)';
      end if;
      update chatgpt_import set status = 'ok', processed_at = now() where id = r.id; ok := ok + 1;
    exception when others then
      update chatgpt_import set status = 'rejected: ' || left(sqlerrm, 80), processed_at = now() where id = r.id; bad := bad + 1;
    end;
  end loop;
  if array_length(keys,1) > 0 then perform apply_lab_enrichment(keys); end if;
  return jsonb_build_object('반영', ok, '거부', bad, '연구실_반영', coalesce(array_length(keys,1),0));
end $function$
;

CREATE OR REPLACE FUNCTION public.kw_field(t text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case
    when t ~* '식품|음료|발효|영양|조리|김치|food|nutri' then 'j'
    when t ~* '의약|약학|약제|치료|진단|질환|백신|항체|의료|임상|약물|병원|건강|암(\s|의|세포|치료)|pharm|medic|clinic|disease|cancer|therap' then 'k'
    when t ~* '농업|작물|식물|종자|축산|동물|수산|어류|미생물|유전자|단백질|바이오|생물|세포|agri|plant|crop|gene|protein|microb' then 'i'
    when t ~* '인공지능|딥러닝|머신러닝|소프트웨어|컴퓨터|데이터|네트워크|알고리즘|영상처리|블록체인|software|comput|network|algorithm|\mAI\M' then 'l'
    when t ~* '배터리|전지|이차전지|태양|에너지|수소|촉매|소재|나노|고분자|합금|반도체|박막|세라믹|battery|energy|catalys|material|nano|polymer|semicond' then 'n'
    when t ~* '건축|건물|콘크리트|토목|교량|도로|수처리|대기오염|폐기물|오염|환경|building|concrete|environ|waste|pollut' then 'o'
    when t ~* '로봇|기계|모터|엔진|차량|자동차|센서|전자|전기|회로|안테나|통신|드론|항공|robot|motor|vehicle|sensor|electr|circuit|antenna' then 'm'
    when t ~* '화합물|화학|광학|레이저|측정|수학|통계|물리|chemi|optic|laser|physic' then 'h'
    when t ~* '교육|교수법|educat' then 'e'
    when t ~* '디자인|예술|음악|공연|콘텐츠|게임|design|music|game' then 'f'
    when t ~* '스포츠|체육|sport' then 'g'
    when t ~* '경영|경제|금융|마케팅|관광|물류|business|econom|financ|marketing' then 'c'
    when t ~* '법학|법률|법제|입법|사법|정책|행정|policy|legal|legislat' then 'd'
    when t ~* '사회복지|복지|사회학|사회적|심리|상담|welfare|psycholog|sociolog' then 'b'
    else '-' end
$function$
;

CREATE OR REPLACE FUNCTION public.original_cache_trim()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare total bigint; victim text;
begin
  delete from original_cache where accessed_at < now() - interval '24 hours';
  select coalesce(sum(length(b64)), 0) into total from original_cache;
  while total > 150000000 loop
    select id into victim from original_cache group by id order by max(accessed_at) asc limit 1;
    exit when victim is null;
    delete from original_cache where id = victim;
    select coalesce(sum(length(b64)), 0) into total from original_cache;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.original_enqueue(fid text, body jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare have int; tot int; st text; at timestamptz; s text; running int;
begin
  select count(*), max(total) into have, tot from original_cache where id = fid;
  if have > 0 and have = tot then
    update original_cache set accessed_at = now() where id = fid and accessed_at < now() - interval '5 minutes';
    return 'ready';
  end if;
  select note, checked_at into st, at from enrich_log where kind = 'original' and target = fid;
  if st = 'notfound' and at > now() - interval '7 days' then return 'notfound'; end if;
  if st = 'failed' and at > now() - interval '10 minutes' then return 'failed'; end if;
  if (st = 'requested' and at > now() - interval '2 minutes') or (st = 'ready' and have > 0) then return 'requested'; end if;
  -- 전체 동시 작업 수 제한
  select count(*) into running from enrich_log where kind = 'original' and note = 'requested' and checked_at > now() - interval '90 seconds';
  if running >= 3 then return 'busy'; end if;
  perform original_cache_trim();
  insert into enrich_log(kind, target, note, checked_at) values ('original', fid, 'requested', now())
    on conflict (kind, target) do update set note = 'requested', checked_at = now();
  select value into s from app_secrets where name = 'original_fetch';
  perform net.http_post(
    url := 'https://fhlxrvdcauwvvumgcokp.supabase.co/functions/v1/original-fetch',
    body := body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-fetch-secret', s),
    timeout_milliseconds := 90000);
  return 'requested';
end $function$
;

CREATE OR REPLACE FUNCTION public.request_original(fid text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from original_files where id = fid and size <= 25000000) then return 'unknown'; end if;
  return original_enqueue(fid, jsonb_build_object('id', fid));
end $function$
;

CREATE OR REPLACE FUNCTION public.request_resolve(p_kind text, p_ident text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k text := lower(trim(coalesce(p_kind,''))); i text := trim(coalesce(p_ident,'')); fid text;
begin
  if k = 'paper' then i := lower(i);
    if i !~ '^(10\.\d{4,9}/\S{1,200}|pmid:\d{1,9})$' then return 'invalid'; end if;
  elsif k = 'patent' then i := upper(i);
    if i !~ '^[A-Z]{2}[0-9A-Z]{4,20}$' then return 'invalid'; end if;
  else return 'invalid'; end if;
  fid := 'r' || substr(md5(k || ':' || i), 1, 25);
  return original_enqueue(fid, jsonb_build_object('id', fid, 'resolve', jsonb_build_object('kind', k, 'ident', i))) || ':' || fid;
end $function$
;

-- ===== 사이트 밖 수집 자료 넣기 (Table Editor만으로) =====
-- 조사 목록 보기: CSV로 내보내 ChatGPT 등에 전달
create or replace view public.collect_1_labs with (security_invoker = true) as select * from public.chatgpt_targets(100000) where kind = 'lab' limit 80;
create or replace view public.collect_2_patents with (security_invoker = true) as select * from public.chatgpt_targets(100000) where kind = 'patent' limit 300;
create or replace view public.collect_3_citations with (security_invoker = true) as select * from public.chatgpt_targets(100000) where kind = 'citation' limit 500;
create or replace view public.collect_4_researchers with (security_invoker = true) as select * from public.chatgpt_targets(100000) where kind = 'researcher' limit 8;
-- chatgpt_import에 CSV를 가져오면 자동으로 import_chatgpt() 실행
create or replace function public.chatgpt_import_auto() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.import_chatgpt(); return null; end $$;
create trigger chatgpt_import_auto after insert on public.chatgpt_import for each statement execute function public.chatgpt_import_auto();
-- 결과 확인: collect_results (가져온 시각·종류별 반영/거부 건수와 거부 이유)
