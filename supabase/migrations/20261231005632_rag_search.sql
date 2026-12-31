-- 지식베이스 검색(rag-search). 기존 표와 함수는 바꾸지 않음
-- 되돌리기: 맨 아래 주석 참고
create extension if not exists vector with schema extensions;

create table if not exists public.rag_chunks (
  id             text primary key,               -- LC-FAQ-001#003
  doc_id         text not null,
  doc_title      text not null,
  section        text not null,
  content        text not null,
  embedding_text text not null,
  text_hash      text generated always as (md5(embedding_text)) stored,
  access         text not null check (access in ('public', 'admin')),
  status         text not null check (status in ('verified', 'needs_confirmation')),
  version        text not null,
  sources        jsonb not null,
  embedding      extensions.vector(768),         -- lib.ts의 DIM과 같아야 함
  embed_model    text,
  updated_at     timestamptz not null default now(),
  check ((embedding is null) = (embed_model is null))
);
comment on table public.rag_chunks is '사용설명서 등 지식베이스 청크와 벡터. 서버만 접근. 수백 건까지는 벡터 색인 없이 전체 비교가 더 정확하고 충분히 빠름';
alter table public.rag_chunks enable row level security;
revoke all on public.rag_chunks from public, anon, authenticated;
grant select, insert, update, delete on public.rag_chunks to service_role;

create table if not exists public.rag_usage (id bigint generated always as identity primary key, ip_hash text not null, at timestamptz not null default now());
comment on table public.rag_usage is '검색 호출 횟수. 2일 뒤 지움. 질문과 IP 원문은 저장하지 않음';
create index if not exists rag_usage_at_idx on public.rag_usage (at);
alter table public.rag_usage enable row level security;
revoke all on public.rag_usage from public, anon, authenticated;

-- 청크 전체를 맞춤: 바뀐 글은 벡터를 비우고, 목록에 없는 청크는 지움
create or replace function public.rag_load(p_chunks jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare gone integer;
begin
  if jsonb_typeof(p_chunks) is distinct from 'array' or jsonb_array_length(p_chunks) = 0 then raise exception '청크가 비어 있음'; end if;
  delete from public.rag_chunks c where not exists (select 1 from jsonb_array_elements(p_chunks) e where e ->> 'id' = c.id);
  get diagnostics gone = row_count;
  insert into public.rag_chunks as c (id, doc_id, doc_title, section, content, embedding_text, access, status, version, sources)
    select e ->> 'id', e ->> 'doc_id', e ->> 'doc_title', e ->> 'section', e ->> 'content', e ->> 'embedding_text', e ->> 'access', e ->> 'status', e ->> 'version', e -> 'sources' from jsonb_array_elements(p_chunks) e
  on conflict (id) do update set doc_id = excluded.doc_id, doc_title = excluded.doc_title, section = excluded.section, content = excluded.content, embedding_text = excluded.embedding_text,
    access = excluded.access, status = excluded.status, version = excluded.version, sources = excluded.sources, updated_at = now(),
    embedding = case when c.embedding_text = excluded.embedding_text then c.embedding end, embed_model = case when c.embedding_text = excluded.embedding_text then c.embed_model end;
  return jsonb_build_object('total', (select count(*) from public.rag_chunks), 'removed', gone, 'pending', (select count(*) from public.rag_chunks where embedding is null));
end $$;

create or replace function public.rag_pending(p_n integer) returns table (id text, text_hash text, embedding_text text) language sql stable security definer set search_path = '' as $$
  select c.id, c.text_hash, c.embedding_text from public.rag_chunks c where c.embedding is null order by c.id limit least(greatest(p_n, 1), 500) $$;

-- 임베딩하는 사이 글이 바뀌었으면(text_hash가 다르면) 저장하지 않음
create or replace function public.rag_save(p_rows jsonb, p_model text) returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.rag_chunks c set embedding = (e ->> 'embedding')::extensions.vector(768), embed_model = p_model, updated_at = now()
    from jsonb_array_elements(p_rows) e where c.id = e ->> 'id' and c.text_hash = e ->> 'text_hash';
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.rag_size(p_model text) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.rag_chunks where embed_model = p_model $$;

-- 권한으로 먼저 거르고, 문서마다 가장 비슷한 청크 하나씩 상위 p_top개. score는 코사인 유사도
create or replace function public.rag_match(p_embedding text, p_model text, p_access text[], p_min double precision, p_top integer)
returns table (id text, doc_id text, doc_title text, section text, content text, status text, version text, sources jsonb, score double precision)
language sql stable security definer set search_path = '' as $$
  select b.* from (
    select distinct on (s.doc_id) s.* from (
      select c.id, c.doc_id, c.doc_title, c.section, c.content, c.status, c.version, c.sources, 1 - (c.embedding operator(extensions.<=>) p_embedding::extensions.vector(768)) as score
        from public.rag_chunks c where c.embed_model = p_model and c.access = any(p_access)) s
    where s.score >= p_min order by s.doc_id, s.score desc, s.id) b
  order by b.score desc, b.id limit least(greatest(p_top, 1), 10) $$;

create or replace function public.rag_allow(p_ip_hash text) returns text language plpgsql security definer set search_path = '' as $$
begin
  delete from public.rag_usage where at < now() - interval '2 days';
  if (select count(*) from public.rag_usage where at > now() - interval '1 minute') >= 30 then return 'minute'; end if;
  if (select count(*) from public.rag_usage where at > now() - interval '1 day') >= 500 then return 'daily'; end if;
  if (select count(*) from public.rag_usage where ip_hash = p_ip_hash and at > now() - interval '1 hour') >= 100 then return 'ip'; end if;
  insert into public.rag_usage (ip_hash) values (left(coalesce(p_ip_hash, '?'), 64));
  return 'ok';
end $$;

revoke execute on function public.rag_load(jsonb), public.rag_pending(integer), public.rag_save(jsonb, text), public.rag_size(text), public.rag_match(text, text, text[], double precision, integer), public.rag_allow(text) from public, anon, authenticated;
grant execute on function public.rag_load(jsonb), public.rag_pending(integer), public.rag_save(jsonb, text), public.rag_size(text), public.rag_match(text, text, text[], double precision, integer), public.rag_allow(text) to service_role;

-- 되돌리기
-- drop function public.rag_load(jsonb), public.rag_pending(integer), public.rag_save(jsonb, text), public.rag_size(text), public.rag_match(text, text, text[], double precision, integer), public.rag_allow(text);
-- drop table public.rag_chunks, public.rag_usage;
-- drop extension vector;  -- 다른 곳에서 쓰지 않을 때만
