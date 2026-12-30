/* 공개 원문 표시. collect-oa가 미리 확인해 둔 결과(lc_oa_flags)를 읽음.
   - 표마다 글자 하나가 논문 한 편: 1 사이트에서 원문 열기, 2·3 출판사 페이지에서 무료로 읽기, 그 밖은 표시하지 않음
   - 논문 목록에 표시를 붙이고, 원문을 열지 못한 논문 화면(reader.js의 msg)에서 출판사 무료 원문을 안내함. "원본 파일 확인" 거르기에도 함께 쓰임
   - 연결에 실패하면 기존 표시(lcmcp.js의 LCOA)를 그대로 씀. 없애려면 index.html의 openaccess.js 줄만 지우면 됨 */
(() => {
  const old = window.LCOA, c = window.LC_SUPABASE;
  if (window.claude?.use || !c?.url || !old) return;
  const KEY = () => new Request(location.origin + '/__lcdb/oaflags/v1'), KEEP = 12 * 3600000;
  let mem = null, job = null;
  async function fetchFlags() {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(c.url + '/rest/v1/rpc/lc_oa_flags', { method: 'POST', signal: ctl.signal, headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' });
      if (!r.ok) throw Error('http');
      const t = await r.json(); if (!t || typeof t !== 'object') throw Error('bad');
      try { await (await caches.open('lc-db-v1')).put(KEY(), new Response(JSON.stringify({ at: Date.now(), t }), { headers: { 'Content-Type': 'application/json' } })); } catch { /* 저장 못 해도 이 화면에서는 씀 */ }
      return t;
    } finally { clearTimeout(tm); }
  }
  function load() {
    return job ??= (async () => {
      try {
        const hit = await (await caches.open('lc-db-v1')).match(KEY()), o = hit && await hit.json();
        if (o?.t) { if (Date.now() - o.at > KEEP) fetchFlags().then(t => { mem = t; }).catch(() => {}); return (mem = o.t); }
      } catch { /* 새로 받음 */ }
      return (mem = await fetchFlags());
    })().catch(async () => { job = null; await old.load(); });
  }
  const flag = (t, j) => mem?.[t]?.[j] || '';
  const of = k => { const [t, j] = String(k).split('-'); return flag(t, +j); };
  const here = k => of(k) === '1' || (!mem && old.flagKey(k) === '1'), free = k => '23'.includes(of(k) || 'x');
  window.LCOA = {
    load, ready: () => !!mem || old.ready(),
    has: v => { const x = v % 1e7, f = flag(Math.floor(x / 100000), x % 100000); return mem ? f === '1' || f === '2' || f === '3' : old.has(v); },
    flagKey: k => here(k) ? '1' : '', free
  };

  /* 논문 목록 */
  async function tags(root) {
    const els = [...root.querySelectorAll('[data-pk]')]; if (!els.length) return;
    await load();
    for (const el of els) {
      const k = el.dataset.pk, p = pData(k);
      if (!el.isConnected || p.retracted || el.querySelector('.nbPdfTag')) continue;
      const t = here(k) ? '원문 바로 보기' : free(k) && p.doi ? '출판사 무료 원문' : '';
      if (t) el.querySelector('b')?.insertAdjacentHTML('afterend', `<span class="nbPdfTag${here(k) ? '' : ' lcoFree'}">${t}</span>`);
    }
  }
  /* DOI가 없는 교수 연결 논문(12·13번 표)에 제목·연도 일치로 확인된 DOI를 붙임(DB paper_ids). 인용 수와 초록도 그 DOI로 다시 조회 */
  window.LCIDS = async p => {
    if (!p || p.doi || p.pmid || !/^1[23]-\d+$/.test(p.k)) return;
    try {
      const r = await fetch(c.url + '/rest/v1/rpc/lc_paper_ids', { method: 'POST', signal: AbortSignal.timeout(6000), headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_keys: [p.k] }) });
      const [doi, pmid] = (r.ok && (await r.json())?.[p.k]) || [];
      if (/^10\.\d{4,9}\/\S+$/.test(doi || '')) { p.doi = doi; BOOK.reading.lookup[p.k] = doi; }
      if (/^\d{1,9}$/.test(pmid || '')) p.pmid = pmid;
      if (p.doi || p.pmid) (async () => { if (p.pending) await p.pending; p.moreChecked = false; await enrich(p, true); })().catch(() => {});
    } catch { /* 없으면 제목으로 찾음 */ }
  };
  const quiet = x => x.catch(() => {}); // 실패하면 원래 화면 그대로 둠
  const tiles = window.hydrateTiles, paper = window.displayPaper;
  if (typeof tiles === 'function') window.hydrateTiles = function (root) { const r = tiles.apply(this, arguments); if (root?.querySelectorAll) quiet(tags(root)); return r; };
  if (typeof paper === 'function') window.displayPaper = function (k) { const r = paper.apply(this, arguments); quiet(load()); return r; };
})();
