-- original-open(원문 바로 전달)용: 이용량을 세고, 이미 아는 공개 원문 주소만 최대 3개 돌려줌
-- 한도: IP(해시)당 1시간 120회, 전체 하루 3,000회. 넘으면 null. 하루 지난 기록은 log_write가 지움
create or replace function public.orig_open(p_id text, p_kind text, p_q text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h text := to_char(now() at time zone 'Asia/Seoul', 'YYYYMMDDHH24'); i text; pid text; d record; res jsonb;
begin
  if p_ip !~ '^[0-9a-f]{16,64}$' then return null; end if;
  if (select r.n from public.service_log_rate r where r.bucket = 'oo:' || h || ':' || p_ip) >= 120
    or (select r.n from public.service_log_rate r where r.bucket = 'ooall:' || left(h, 8)) >= 3000 then return null; end if;
  insert into public.service_log_rate as r (bucket, n) values ('oo:' || h || ':' || p_ip, 1), ('ooall:' || left(h, 8), 1) on conflict (bucket) do update set n = r.n + 1;

  if p_id is not null then
    select jsonb_build_array(jsonb_build_object('url', f.url, 'source', coalesce(f.source, '공개 원문'), 'size', f.size)) into res
      from public.original_files f where f.id = p_id and f.size <= 25000000 and coalesce(f.ext, 'pdf') = 'pdf';
    return coalesce(res, '[]');
  end if;

  i := case when p_kind = 'patent' then upper(p_q) else lower(p_q) end;
  if p_kind = 'paper' and i ~ '^key:1[23]-\d{1,7}$' and not exists (select 1 from public.original_candidates c where c.kind = 'paper' and c.ident = i) then
    pid := substr(i, 5);
    select x.doi, x.pmid into d from public.paper_ids x where x.paper_id = pid;
    i := coalesce(lower(d.doi), 'pmid:' || d.pmid); if i is null then return '[]'; end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('url', z.url, 'source', z.source) order by z.o), '[]') into res from (
    select q.url, q.source, min(q.o) o from (
      select f.url, coalesce(f.source, '공개 원문') source, case when f.url like 'https://pmc-oa-opendata.%' then 0 else 1 end o
        from public.original_files f where f.id = 'r' || substr(md5(p_kind || ':' || i), 1, 25)
      union all
      select c.url, coalesce(c.source, '공개 원문'), case when c.url like 'https://pmc-oa-opendata.%' then 0 else 2 end
        from public.original_candidates c where c.kind = p_kind and c.ident = i) q
    where q.url ~ '^https://' group by q.url, q.source order by 3 limit 3) z;
  return res;
end $$;
revoke all on function public.orig_open(text, text, text, text) from public, anon, authenticated;
grant execute on function public.orig_open(text, text, text, text) to service_role;
