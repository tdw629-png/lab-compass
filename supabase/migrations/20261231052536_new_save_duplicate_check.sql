-- 중복 검사에서 새 논문의 별칭 v가 기존 행의 열 v와 이름이 같아, 기존 행끼리 비교되어 항상 "이미 넣은 논문"으로 막혔음. 별칭을 나눔
create or replace function public.new_save(p_rows jsonb, p_codes text) returns integer language plpgsql security definer set search_path = '' as $$
declare n0 integer; n integer := jsonb_array_length(p_rows); k integer := 0; cn integer; room integer; part jsonb;
begin
  if n = 0 or n > 5000 or length(p_codes) <> n or p_codes !~ '^[a-p]+$' then raise exception '새 논문 자료의 형식이 맞지 않음'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) v where jsonb_array_length(v) <> 11 or v ->> 10 !~ '^\d{1,9}$' or v ->> 1 !~ '^\d{4}$') then raise exception '새 논문 행의 형식이 맞지 않음'; end if;
  perform pg_advisory_xact_lock(771122);
  select row_count into n0 from public.research_tables where table_no = 95 for update;
  if exists (select 1 from public.research_chunks c cross join lateral jsonb_array_elements(c.rows) old(r) join jsonb_array_elements(p_rows) fresh(r) on fresh.r ->> 10 = old.r ->> 10 where c.table_no = 95) then raise exception '이미 넣은 논문이 섞여 있음'; end if;
  while k < n loop
    cn := (n0 + k) / 1000; room := least(1000 - (n0 + k) % 1000, n - k);
    select jsonb_agg(v order by o) into part from jsonb_array_elements(p_rows) with ordinality e(v, o) where o > k and o <= k + room;
    insert into public.research_chunks as c (table_no, chunk_no, row_from, row_count, rows) values (95, cn, cn * 1000, room, part)
      on conflict (table_no, chunk_no) do update set rows = c.rows || excluded.rows, row_count = c.row_count + excluded.row_count;
    k := k + room;
  end loop;
  update public.research_tables set row_count = n0 + n where table_no = 95;
  update public.research_oa_index set flags = flags || repeat('-', n), updated_at = now() where table_no = 95;
  update public.research_field_index set codes = codes || p_codes, updated_at = now() where table_no = 95;
  -- PMC에는 몇 주 늦게 올라오기도 해서 최근 3,000편은 매번 다시 확인
  update public.pmc_scan_state set total = n0 + n, next_row = least(next_row, greatest(0, n0 - 3000)), done_at = null where table_no = 95;
  return n;
end $$;
