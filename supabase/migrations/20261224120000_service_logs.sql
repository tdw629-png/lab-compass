-- 서비스 로그 (2026-12-24)
-- 브라우저 → Edge Function(service-log) → log_write() → service_logs
-- 개인정보·검색어·질문·메모·오류 메시지 원문은 담을 열이 없습니다. code와 source는 짧은 식별자만 들어갑니다.
begin;

create table if not exists public.service_logs (
  id          bigint generated always as identity primary key,
  event_name  text        not null check (event_name ~ '^[a-z_]{3,40}$'),
  level       text        not null check (level in ('info','warn','error')),
  page        text        not null check (page ~ '^[a-z_]{2,20}$'),
  duration_ms integer     check (duration_ms between 0 and 600000),
  code        text        check (code ~ '^[A-Za-z0-9_]{1,40}$'),
  source      text        check (source ~ '^[A-Za-z0-9_.-]{1,40}(:[0-9]{1,6})?$'),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);
comment on table  public.service_logs is '서비스 로그. 30일 보관. 개인정보와 입력 원문은 저장하지 않음';
comment on column public.service_logs.event_name  is '이벤트명 (Edge Function의 허용 목록)';
comment on column public.service_logs.level       is '로그 레벨: info, warn, error';
comment on column public.service_logs.page        is '화면 이름만. 주소의 검색어는 저장하지 않음';
comment on column public.service_logs.duration_ms is '처리 시간(밀리초)';
comment on column public.service_logs.code        is '세부 구분 또는 오류 종류. 예: http_429, TypeError';
comment on column public.service_logs.source      is '발생 위치. 예: lc_api, reader.js:945';
comment on column public.service_logs.occurred_at is '브라우저에서 발생한 시각';
comment on column public.service_logs.received_at is '서버가 받은 시각';

create index if not exists service_logs_received_idx on public.service_logs (received_at);
create index if not exists service_logs_event_idx    on public.service_logs (event_name, occurred_at desc);
create index if not exists service_logs_problem_idx  on public.service_logs (occurred_at desc) where level <> 'info';

-- 요청 빈도 계산용. IP 원문이 아니라 날마다 바뀌는 해시만 잠시 보관(다음 날 정리)
create table if not exists public.service_log_rate (
  bucket     text primary key check (length(bucket) <= 80),
  n          integer not null,
  created_at timestamptz not null default now()
);

-- RLS를 켜고 정책을 만들지 않음 = 공개 키와 로그인 사용자는 조회·추가·수정·삭제 모두 불가
alter table public.service_logs     enable row level security;
alter table public.service_log_rate enable row level security;
revoke all on public.service_logs, public.service_log_rate from public, anon, authenticated, service_role;
revoke all on sequence public.service_logs_id_seq from public, anon, authenticated, service_role;
grant select on public.service_logs to service_role;

-- 빈도 제한과 저장을 한 번에 처리. 한도를 넘으면 아무것도 저장하지 않음
--   같은 IP 1분 300건, 같은 IP 하루 2,000건, 전체 하루 5,000건 (강의실처럼 IP를 같이 쓰는 경우를 고려)
create or replace function public.log_write(p_ip_hash text, p_rows jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  cnt int; v_n int;
  d  text := to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDD');
  mi text := to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDDHH24MI');
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{16,64}$' then return 'invalid'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return 'invalid'; end if;
  cnt := jsonb_array_length(p_rows);
  if cnt < 1 or cnt > 20 then return 'invalid'; end if;

  begin
    insert into public.service_log_rate as r (bucket, n) values ('m:' || mi || ':' || p_ip_hash, cnt)
      on conflict (bucket) do update set n = r.n + excluded.n where r.n + excluded.n <= 300;
    if not found then raise exception using errcode = 'LC429'; end if;

    insert into public.service_log_rate as r (bucket, n) values ('d:' || d || ':' || p_ip_hash, cnt)
      on conflict (bucket) do update set n = r.n + excluded.n where r.n + excluded.n <= 2000;
    if not found then raise exception using errcode = 'LC429'; end if;

    insert into public.service_log_rate as r (bucket, n) values ('all:' || d, cnt)
      on conflict (bucket) do update set n = r.n + excluded.n where r.n + excluded.n <= 5000
      returning r.n into v_n;
    if not found then raise exception using errcode = 'LC429'; end if;
  exception when sqlstate 'LC429' then return 'limited';
  end;

  insert into public.service_logs (event_name, level, page, duration_ms, code, source, occurred_at)
  select x.event_name, x.level, x.page, x.duration_ms, x.code, x.source, x.occurred_at
  from jsonb_to_recordset(p_rows) as x(event_name text, level text, page text, duration_ms int, code text, source text, occurred_at timestamptz);

  -- 그날의 첫 저장 때 한 번만 오래된 자료 정리
  if v_n = cnt then
    delete from public.service_logs     where received_at < now() - interval '30 days';
    delete from public.service_log_rate where created_at  < now() - interval '1 day';
  end if;
  return 'ok';
end $$;
revoke all on function public.log_write(text, jsonb) from public, anon, authenticated;
grant execute on function public.log_write(text, jsonb) to service_role;

commit;
