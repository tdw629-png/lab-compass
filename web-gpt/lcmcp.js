/* 랩나침반 아티팩트판 DB 연결
   브라우저에서 Supabase로 직접 요청할 수 없는 환경이라, 보는 사람의 Supabase 커넥터(execute_sql)로 읽습니다.
   - rows(t, base): site_rows(t, base)와 같은 행 배열. 큰 표는 2,500행씩 나눠 동시에 4개까지 요청
   - yearly(keys): lab_yearly 뷰의 연도별 건수
   읽기 전용 SELECT만 보냅니다. */
(() => {
  const PID = 'fhlxrvdcauwvvumgcokp';
  const SRC = {
    2: ['notices', 'key'], 3: ['notices', 'key'], 6: ['schools', 'key'],
    7: ['labs', 'key'], 11: ['labs', 'key'],
    12: ['papers', 'paper_id'], 13: ['papers', 'paper_id'],
    15: ['patents', 'row_key'], 16: ['patents', 'row_key'],
    17: ['projects', 'row_key'], 18: ['projects', 'row_key']
  };
  const CHUNK = 2500, PARALLEL = 4;
  let mcpP;
  const mcp = () => mcpP ??= (window.claude?.use ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null));

  function parsePayload(r) {
    const texts = [];
    if (typeof r?.payload === 'string') texts.push(r.payload);
    else if (r?.payload && typeof r.payload === 'object') {
      if (typeof r.payload.result === 'string') texts.push(r.payload.result);
      else if (Array.isArray(r.payload)) return r.payload;
    }
    for (const c of r?.result?.content || r?.content || []) if (c?.type === 'text') texts.push(c.text);
    for (let t of texts) {
      try {
        const o = JSON.parse(t);
        if (Array.isArray(o)) return o;
        if (typeof o?.result === 'string') t = o.result;
        else if (o?.error) throw Error(o.error.message || 'DB 오류');
      } catch (e) { if (e.message && !/JSON|Unexpected|token/i.test(e.message)) throw e; }
      // 안내 문장 안에도 같은 태그 이름이 나오므로, 실제 데이터 블록(배열로 시작)만 골라 읽음
      const m = t.match(/<untrusted-data-([0-9a-f-]+)>\s*(\[[\s\S]*\])\s*<\/untrusted-data-\1>/);
      if (m) return JSON.parse(m[2]);
      if (/error/i.test(t)) throw Error(t.slice(0, 200));
    }
    throw Error('DB 응답을 읽지 못했어요');
  }

  async function sql(query) {
    const m = await mcp();
    if (!m) throw Object.assign(Error('Supabase 커넥터를 쓸 수 없어요'), { code: 'no_mcp' });
    return parsePayload(await m.callTool('Supabase', 'execute_sql', { project_id: PID, query }));
  }

  async function pool(jobs, n) {
    const out = new Array(jobs.length); let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
      while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); }
    }));
    return out;
  }

  async function rows(t, base) {
    const src = SRC[t];
    t = Number(t); base = Number(base);
    if (!src || !Number.isInteger(t) || !Number.isInteger(base) || base <= 0) throw Error('지원하지 않는 표');
    const [tbl, col] = src, idx = `(case when ${col} ~ '^[0-9]+-[0-9]+$' then split_part(${col},'-',2)::int end)`;
    const jobs = [];
    for (let a = 0; a < base; a += CHUNK) {
      const b = Math.min(base, a + CHUNK) - 1;
      jobs.push(async () => {
        const q = `select coalesce(jsonb_agg(raw order by ${idx}),'[]'::jsonb) as r, count(*)::int as n from ${tbl} where ${col} like '${t}-%' and ${idx} between ${a} and ${b}`;
        let res;
        try { res = await sql(q); } catch (e) { if (e.code === 'no_mcp') throw e; res = await sql(q); }
        const r = res?.[0]?.r, list = typeof r === 'string' ? JSON.parse(r) : r;
        if (!Array.isArray(list) || list.length !== b - a + 1) throw Error(t + '번 표 ' + a + '행부터 행 수 불일치');
        return list;
      });
    }
    return (await pool(jobs, PARALLEL)).flat();
  }

  async function yearly(keys) {
    const ok = keys.filter(k => /^\d{1,2}-\d{1,6}$/.test(k));
    if (!ok.length) return [];
    return sql(`select lab_key, kind, year, n from lab_yearly where lab_key in (${ok.map(k => `'${k}'`).join(',')})`);
  }

  window.LCMCP = { rows, yearly, sql };
})();
