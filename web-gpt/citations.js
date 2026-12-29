/* 자동 수집한 인용 수와 철회 공지 표시(collect-crossref가 1시간마다 Crossref에서 받아 DB에 저장한 값).
   - 논문 목록: 인용 수가 비어 있던 논문에 채움. 원래 있던 값은 바꾸지 않음
   - 연구실 상세: 연결된 논문의 인용 현황(발행 연도별 합계, 많이 인용된 논문)
   - 기존 함수의 본문은 바꾸지 않고 실행 뒤에 덧붙임. DB에 연결하지 못하면 아무것도 하지 않음
   - 없애려면 index.html의 citations.js 줄만 지우면 됨 */
(() => {
  if (window.claude?.use || !window.LC_SUPABASE?.url) return; // 아티팩트판은 DB를 직접 부를 수 없음
  const known = new Map(), labs = new Map();
  async function rpc(fn, args) {
    const c = window.LC_SUPABASE, ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`${c.url}/rest/v1/rpc/${fn}`, { method: 'POST', signal: ctl.signal, headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      if (!r.ok) throw Error('http');
      return await r.json();
    } finally { clearTimeout(tm); }
  }
  const day = iso => iso ? new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).replaceAll('-', '.') : '';
  /* DOI가 잘못 연결된 자료에 철회 표시를 붙이지 않도록 제목을 대조 */
  function sameTitle(a, b) {
    if (!a || !b) return false;
    if (simple(a) === simple(b)) return true;
    const words = s => new Set((String(s).normalize('NFKC').toLowerCase().match(/[a-z0-9α-ω가-힣]+/g) || []).filter(x => x.length > 2)), x = words(a), y = words(b);
    return x.size > 2 && [...x].filter(w => y.has(w)).length / x.size >= .6;
  }

  /* 1. 논문 목록 */
  async function fill(root) {
    const items = [...root.querySelectorAll('[data-pk]')].map(el => ({ el, p: pData(el.dataset.pk) })).filter(x => x.p.doi);
    await Promise.all(items.map(x => cachedCount(x.p)));
    const need = [...new Set(items.map(x => x.p.doi))].filter(d => !known.has(d)).slice(0, 200);
    if (need.length) {
      const got = await rpc('lc_crossref', { p_dois: need });
      need.forEach(d => known.set(d, null)); got.forEach(m => known.set(m.d, m));
    }
    for (const { el, p } of items) {
      const m = known.get(p.doi); if (!m) continue;
      if (!p.cite && Number.isInteger(m.c)) p.cite = { count: m.c, source: 'Crossref', day: day(m.at) };
      const tile = el.querySelector('.tilecount'); if (tile && p.cite && !tile.textContent) tile.textContent = '인용 ' + fmt(p.cite.count) + '회';
      if (m.r && !p.retracted && sameTitle(p.title, m.t)) {
        p.retracted = true;
        tile?.insertAdjacentHTML('beforebegin', '<strong>철회 표시</strong>');
      }
    }
  }

  /* 2. 연구실 상세 */
  function chart(list) {
    const dated = list.filter(x => x.y); if (new Set(dated.map(x => x.y)).size < 2) return '';
    const end = Math.max(...dated.map(x => x.y)), start = Math.max(end - 9, Math.min(...dated.map(x => x.y))), old = dated.filter(x => x.y < start);
    const cols = Array.from({ length: end - start + 1 }, (_, i) => ({ label: String(start + i), set: dated.filter(x => x.y === start + i) }));
    if (old.length) cols.unshift({ label: '~' + (start - 1), set: old });
    const v = cols.map(c => c.set.reduce((s, x) => s + x.c, 0)), max = Math.max(1, ...v), W = 520, H = 170, T = 22, B = 24, step = W / cols.length, bw = Math.min(34, step - 8);
    return `<div class="lcf-charts"><figure><figcaption>발행 연도별 인용 수</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc('발행 연도별 인용 수. ' + cols.map((c, i) => c.label + ' ' + fmt(v[i]) + '회').join(', '))}"><line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" class="ax"/>
      ${cols.map((c, i) => { const x = i * step + (step - bw) / 2, h = (H - T - B) * v[i] / max, r = Math.min(3, h), t = H - B - h;
        return `<g><title>${c.label}년 논문 ${fmt(c.set.length)}편, 인용 ${fmt(v[i])}회</title><rect x="${i * step}" y="0" width="${step}" height="${H}" fill="transparent"/>${v[i] ? `<path class="bar" d="M${x} ${H - B}V${t + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${H - B}Z"/>` : ''}${c.set.length ? `<text class="v" x="${x + bw / 2}" y="${t - 6}">${fmt(v[i])}</text>` : ''}<text x="${x + bw / 2}" y="${H - 7}">${c.label}</text></g>`; }).join('')}</svg></figure></div>`;
  }
  function view(list) {
    const sum = list.reduce((s, x) => s + x.c, 0), top = list.filter(x => x.c > 0).slice(0, 5), max = Math.max(1, ...top.map(x => x.c));
    const bad = list.filter(x => x.r), last = list.map(x => x.at).sort().at(-1);
    const grown = list.reduce((s, x) => s + (x.h?.length > 1 ? x.c - x.h.at(-2)[1] : 0), 0);
    const open = x => /^\d{1,3}-\d{1,7}$/.test(x.k) ? `<button type="button" class="btn" onclick="openRow('${x.k}')" aria-label="${esc(x.n || x.t)} 보기">논문 보기</button>` : '<em></em>';
    return `<ul class="lcf-sum"><li><b>인용</b> ${fmt(sum)}회 <small>확인한 논문 ${fmt(list.length)}편 합계</small></li>${grown > 0 ? `<li><b>변화</b> <strong>${fmt(grown)}회 늘었어요</strong> <small>지난번에 값이 바뀐 때와 비교</small></li>` : ''}</ul>
     ${bad.length ? `<p class="lcc-warn">철회 공지가 등록된 논문이 있어요: ${bad.map(x => esc(x.n || x.t) + (sameTitle(x.n, x.t) ? '' : ' (DOI의 제목이 달라 확인 필요)')).join(', ')}</p>` : ''}
     ${chart(list)}
     ${top.length ? `<h4>많이 인용된 논문</h4><ol class="lcf-orgs lcr-top">${top.map(x => `<li><span>${esc(x.n || x.t)}${x.y ? ` <small>${x.y}</small>` : ''}</span><i style="--w:${(x.c / max * 100).toFixed(1)}%"></i><b>${fmt(x.c)}회</b>${open(x)}</li>`).join('')}</ol>` : '<p class="muted">아직 인용된 기록이 없어요.</p>'}
     <p class="hint">DOI가 확인된 논문만 더한 값이라 실제보다 적을 수 있어요. 인용 수는 분야와 발행 시기에 따라 크게 달라 연구실의 우열을 뜻하지 않아요.<br>출처 ${safeLink('https://www.crossref.org/', 'Crossref')} · ${esc(day(last))} 수집</p>`;
  }
  async function lab(k) {
    if (isPaper(k) || !profile(k) || !linked(k).some(([l]) => l === '논문·학회 발표')) return;
    if (!labs.has(k)) labs.set(k, rpc('lc_crossref_lab', { p_key: k }).catch(e => { labs.delete(k); throw e; }));
    const list = await labs.get(k), el = document.getElementById('viewer');
    if (!list.length || stack.at(-1)?.k !== k || el.querySelector('.lcr')) return;
    const html = `<details class="lcf lcr"><summary>논문 인용 현황 <small>${fmt(list.length)}편 확인</small>${ico('chevron-down', 18)}</summary><div class="lcf-body">${view(list)}</div></details>`;
    const at = el.querySelector('.lcf') || el.querySelector('.assoc')?.previousElementSibling;
    at?.insertAdjacentHTML('beforebegin', html);
  }

  const quiet = p => p.catch(() => {}); // 실패하면 원래 화면 그대로 둠
  const tiles = window.hydrateTiles, detail = window.displayDetail;
  if (typeof tiles === 'function') window.hydrateTiles = function (root) { const r = tiles.apply(this, arguments); if (root?.querySelectorAll) quiet(fill(root)); return r; };
  if (typeof detail === 'function') window.displayDetail = function (k) { const r = detail.apply(this, arguments); quiet(lab(k)); return r; };
})();
