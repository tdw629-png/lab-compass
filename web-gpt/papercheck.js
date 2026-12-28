/* 논문 상태 확인: DOI가 있는 논문의 철회·정정 공지, 연구비 지원기관, 이용 조건을 Crossref(공개 데이터, 키 없음)에서 찾아 보여 줌.
   - 철회 정보에는 Crossref가 함께 공개하는 Retraction Watch 기록이 들어 있음
   - 논문 상세를 열 때 논문 한 편에 한 번만 조회. 피인용 수·초록 조회(reader.js의 crossrefData)와 같은 응답을 나눠 씀
   - DOI만 보냄. 검색어·메모 등 이용자가 쓴 내용은 보내지 않음
   - 아티팩트판은 외부 API를 부를 수 없어 칸을 만들지 않음 */
window.LCCheck = (() => {
  const on = !window.claude?.use, jobs = new Map(), done = new Map();
  const RETRACT = new Set(['retraction', 'withdrawal', 'removal']);
  const KIND = { retraction: '철회', withdrawal: '게재 취소', removal: '삭제', partial_retraction: '일부 철회', expression_of_concern: '우려 표명', correction: '정정', corrigendum: '정정', erratum: '정오표', addendum: '추가 설명', clarification: '설명 보완', new_version: '새 버전', new_edition: '개정판', reinstatement: '철회 취소' };
  const kindOf = u => KIND[String(u.type || '').toLowerCase().replace(/[\s-]+/g, '_')] || '변경 공지';
  const typeOf = u => String(u.type || '').toLowerCase().replace(/[\s-]+/g, '_');
  const dayOf = d => { const a = d?.['date-parts']?.[0]; return a?.[0] ? a.map((n, i) => i ? String(n).padStart(2, '0') : n).join('.') : ''; };

  /* 결과: 논문 정보 / null(Crossref에 없는 DOI). 연결 실패는 예외로 알리고 저장하지 않음 */
  function work(doi) {
    if (!jobs.has(doi)) jobs.set(doi, (async () => {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000);
      try {
        const r = await fetch('https://api.crossref.org/works/' + encodeURIComponent(doi), { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
        if (r.status === 404) return null;
        if (!r.ok) throw Error('http');
        return (await r.json()).message || null;
      } finally { clearTimeout(tm); }
    })().catch(e => { jobs.delete(doi); throw e; }));
    return jobs.get(doi);
  }

  /* 같은 공지가 출판사와 Retraction Watch 양쪽에 있으면 하나로 합침 */
  function merge(list) {
    const m = new Map();
    for (const u of Array.isArray(list) ? list : []) {
      const id = normalDoi(u.DOI) + '|' + kindOf(u), old = m.get(id) || { doi: normalDoi(u.DOI), kind: kindOf(u), type: typeOf(u), day: '', from: new Set() };
      old.day ||= dayOf(u.updated);
      old.from.add(u.source === 'retraction-watch' ? 'Retraction Watch' : '출판사');
      m.set(id, old);
    }
    return [...m.values()].sort((a, b) => RETRACT.has(b.type) - RETRACT.has(a.type) || b.day.localeCompare(a.day));
  }
  /* DOI가 잘못 연결된 자료에 철회 표시를 붙이지 않도록 제목을 대조 */
  function sameTitle(p, w) {
    const words = s => new Set((stripTags(s).normalize('NFKC').toLowerCase().match(/[a-z0-9α-ω가-힣]+/g) || []).filter(x => x.length > 2));
    const a = words(p.title);
    return [...(w.title || []), ...(w['original-title'] || [])].some(t => {
      if (simple(t).includes(simple(p.title))) return true;
      const b = words(t), hit = [...a].filter(x => b.has(x)).length;
      return a.size > 2 && hit / a.size >= .6;
    });
  }
  function licenseOf(w) {
    const list = (w.license || []).filter(x => /^https?:\/\//i.test(x.URL || '')), now = Date.now();
    const live = list.filter(x => !(x.start?.timestamp > now)), cc = live.find(x => /creativecommons\.org/i.test(x.URL));
    if (cc) {
      const m = cc.URL.match(/creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)(?:\/([\d.]+))?/i), c = (m?.[2] || '').toLowerCase();
      if (m?.[1].toLowerCase() === 'publicdomain') return { url: cc.URL, name: 'CC0·퍼블릭 도메인', note: '자유롭게 다시 쓸 수 있어요.' };
      const parts = c.split('-'), limit = [parts.includes('nc') && '비영리로만', parts.includes('nd') && '내용을 바꾸지 않고', parts.includes('sa') && '같은 조건으로 공개하면'].filter(Boolean);
      return { url: cc.URL, name: 'CC ' + c.toUpperCase() + (m?.[3] ? ' ' + m[3] : ''), note: '출처를 밝히면 ' + (limit.length ? limit.join(', ') + ' ' : '') + '다시 쓸 수 있어요.' };
    }
    const own = live.find(x => x['content-version'] === 'vor') || live.find(x => x['content-version'] !== 'tdm') || live[0];
    return own ? { url: own.URL, name: '출판사 이용 조건', note: '그림이나 본문을 다시 쓰려면 조건을 먼저 확인하세요.' } : null;
  }
  function read(p, w) {
    const names = new Map();
    for (const f of w.funder || []) if (f.name) {
      const s = names.get(f.name.trim()) || new Set();
      for (const a of f.award || []) if (a) s.add(String(a).trim());
      names.set(f.name.trim(), s);
    }
    return { same: sameTitle(p, w), news: merge(w['updated-by']), about: merge(w['update-to']), funds: [...names].map(([name, s]) => ({ name, awards: [...s] })), lic: licenseOf(w), day: shortDate() };
  }

  const link = (doi, txt) => safeLink('https://doi.org/' + encodeURI(doi).replaceAll('?', '%3F').replaceAll('#', '%23'), txt);
  const line = u => `<li><strong>${u.kind}</strong> ${esc([u.day, [...u.from].join('·') + ' 기록'].filter(Boolean).join(' · '))} ${u.doi ? link(u.doi, '공지 보기') : ''}</li>`;
  const cut = (list, n, draw, more) => list.slice(0, n).map(draw).join('') + (list.length > n ? `<li>${more(list.length - n)}</li>` : '');
  function view(p, d) {
    const bad = d.news.some(u => RETRACT.has(u.type));
    const state = d.news.length ? `<ul>${cut(d.news, 6, line, n => `그 밖의 공지 ${fmt(n)}건`)}</ul>${bad ? '<p>철회된 논문은 연구 근거로 쓰기 전에 공지에서 사유를 확인하세요.</p>' : ''}`
      : p.retracted ? '<p>Crossref에는 공지가 없지만 다른 색인에 철회 표시가 있어요. 출판사 페이지에서 확인하세요.</p>'
      : '<p>등록된 철회·정정 공지가 없어요.</p>';
    return `${d.same ? '' : '<p class="lcc-warn">DOI에 등록된 제목이 이 자료의 제목과 달라요. 같은 논문인지 DOI에서 먼저 확인하세요.</p>'}
     <dl><div${bad ? ' class="lcc-bad"' : ''}><dt>철회·정정</dt><dd>${state}${d.about.length ? `<p>이 글은 다른 논문에 대한 공지예요.</p><ul>${cut(d.about, 4, line, n => `그 밖의 논문 ${fmt(n)}편`).replaceAll('공지 보기', '대상 논문')}</ul>` : ''}</dd></div>
     <div><dt>연구비 지원</dt><dd>${d.funds.length ? `<ul>${cut(d.funds, 8, f => `<li>${esc(f.name)}${f.awards.length ? ` <small>과제번호 ${esc(f.awards.slice(0, 4).join(', '))}${f.awards.length > 4 ? ` 외 ${f.awards.length - 4}건` : ''}</small>` : ''}</li>`, n => `그 밖의 기관 ${fmt(n)}곳`)}</ul>` : '<p class="muted">출판사가 등록한 정보가 없어요.</p>'}</dd></div>
     <div><dt>이용 조건</dt><dd>${d.lic ? `<p>${safeLink(d.lic.url, d.lic.name)} ${d.lic.note}</p>` : '<p class="muted">출판사가 등록한 정보가 없어요.</p>'}</dd></div></dl>
     <p class="hint">출판사 등록이 늦거나 빠질 수 있어요. 출처 ${link(p.doi, 'DOI')} · Crossref, Retraction Watch · ${esc(d.day)} 조회</p>`;
  }

  const box = p => stack.at(-1)?.k === p.k ? document.getElementById('lcCheck') : null;
  function draw(p) {
    const el = box(p), d = done.get(p.k); if (!el || !d) return;
    const html = d === 'fail' ? '<p class="muted">Crossref에 연결하지 못했어요.</p><button type="button" class="btn" onclick="LCCheck.retry()">다시 확인</button>'
      : d === 'none' ? '<p class="muted">Crossref에 등록되지 않은 DOI라 철회·정정 여부를 확인할 수 없어요.</p>' : d === 'wait' ? '<p class="muted">철회·정정 여부를 확인하고 있어요…</p>' : view(p, d);
    el.closest('section').hidden = false;
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  }
  /* refreshPaper가 부름. DOI가 나중에 확인되는 논문도 있어 화면이 바뀔 때마다 살펴봄 */
  function show(p) {
    if (!on || !p.doi || !box(p)) return;
    if (!done.has(p.k)) {
      done.set(p.k, 'wait');
      work(p.doi).then(w => {
        const d = w ? read(p, w) : 'none'; done.set(p.k, d);
        if (w && d.same && !p.retracted && d.news.some(u => RETRACT.has(u.type)) && !d.news.some(u => u.type === 'reinstatement')) { p.retracted = true; refreshPaper(p); }
      }).catch(() => done.set(p.k, 'fail')).finally(() => draw(p));
    }
    draw(p);
  }
  return {
    on, work, show,
    slot: () => on ? '<section class="lcc" hidden><h3>논문 상태 확인</h3><div id="lcCheck" aria-live="polite"></div></section>' : '',
    retry() { const p = pData(stack.at(-1).k); done.delete(p.k); show(p); }
  };
})();
