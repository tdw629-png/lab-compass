/* 연구 주제 동향: 연결된 논문의 연구 주제를 OpenAlex(공개 데이터, CC0)에서 찾아
   연도별 논문 수(한국·세계)와 최근 5년 국내 기관을 보여 줌.
   - 이용자가 칸을 열 때만 조회하고, 결과는 브라우저에 7일 동안 저장해 다시 받지 않음
   - 논문 번호와 주제 번호만 보냄. 검색어·메모 등 이용자가 쓴 내용은 보내지 않음
   - 아티팩트판은 외부 API를 부를 수 없어 칸을 만들지 않음 */
window.LCField = (() => {
  const API = 'https://api.openalex.org/', KEEP = 7 * 864e5, STORE = 'lc_field_v1', MAX_PAPERS = 50;
  const ok = !window.claude?.use;
  const FIELDS = { 11: '농업·생물과학', 12: '예술·인문학', 13: '생화학·유전학·분자생물학', 14: '경영·회계', 15: '화학공학', 16: '화학', 17: '컴퓨터과학', 18: '의사결정과학', 19: '지구·행성과학', 20: '경제학·금융', 21: '에너지', 22: '공학', 23: '환경과학', 24: '면역학·미생물학', 25: '재료과학', 26: '수학', 27: '의학', 28: '신경과학', 29: '간호학', 30: '약학·독성학', 31: '물리학·천문학', 32: '심리학', 33: '사회과학', 34: '수의학', 35: '치의학', 36: '보건 관련 학문' };
  /* OpenAlex 기관 번호 → 사이트에서 쓰는 이름. 없는 기관은 영문 이름 그대로 표시 */
  const ORG = Object.fromEntries('139264467=서울대학교|193775966=연세대학교|197347611=고려대학교|848706=성균관대학교|157485424=한국과학기술원|4575257=한양대학교|35928602=경희대학교|4921948=부산대학교|31419693=경북대학교|111277659=전남대학교|40542001=울산대학교|196345858=충남대학교|123900574=포항공과대학교|67900169=중앙대학교|87111246=가톨릭대학교|80611190=전북대학교|138925566=이화여자대학교|191879574=인하대학교|24062138=건국대학교|2801680663=서울아산병원|55240360=영남대학교|165507594=강원대학교|189442560=경상국립대학교|163753206=충북대학교|2802194831=삼성서울병원|57664883=아주대학교|2802835388=서울대학교병원|58716616=한국과학기술연구원(KIST)|205490536=동국대학교|8991828=국립부경대학교|89015989=단국대학교|28777354=세종대학교|12832649=가천대학교|142401562=한국전자통신연구원(ETRI)|2803058125=분당서울대학교병원|4210139925=한국기초과학지원연구원|152238500=조선대학교|146824383=한림대학교|88761825=과학기술연합대학원대학교|48566637=울산과학기술원|104338594=인제대학교|83202590=제주대학교|52010207=계명대학교|39534123=광주과학기술원|148751991=서강대학교|4405259277=삼성전자|24541011=순천향대학교|141371507=숭실대학교|51226738=동아대학교|124633538=서울시립대학교|77079311=원광대학교|155671955=한국원자력연구원|94588446=홍익대학교|110273157=국민대학교|118373667=서울과학기술대학교|4210160144=서울성모병원|206597221=국립공주대학교|83436808=한국외국어대학교|146429904=인천대학교|161024014=광운대학교|4210104335=기초과학연구원(IBS)|2800443534=농촌진흥청|73616290=한국생명공학연구원|28615091=경기대학교|4210148737=차의과학대학교|2799970807=세브란스병원|39705031=대구가톨릭대학교|89004649=한국생산기술연구원|89440247=명지대학교|4210120052=국립암센터|31766871=숙명여자대학교|197867492=국립한국해양대학교|4210151417=한국화학연구원|174101054=국립창원대학교|9323808=대구대학교|4405258769=연세대학교(미래)|199143407=국립순천대학교|21028721=을지대학교|204974687=동의대학교|2801036362=국방과학연구소|2799611809=한국표준과학연구원|120158604=국립군산대학교|4210100437=서울특별시보라매병원|157264075=상명대학교|162706563=호서대학교|145808223=국립한밭대학교|193352282=대구경북과학기술원|113409471=국립금오공과대학교|4405258752=고려대학교구로병원|4210088426=가천대 길병원|112728665=한남대학교|133533813=국립강릉원주대학교|3019177047=한국건설기술연구원|4210115854=부산대학교병원|4210111434=한국기계연구원|4210144108=강남세브란스병원|4210103535=강북삼성병원|4210092150=전남대학교병원|4210142421=한국지질자원연구원|133437993=한국해양과학기술원'.split('|').map(s => s.split('=')));
  const tail = s => String(s || '').split('/').pop();
  const thisYear = () => +new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 4);
  let mem = {}, now = null, serial = 0;
  try { mem = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { mem = {}; }

  function remember(key, v) {
    mem[key] = { at: Date.now(), v };
    const list = Object.entries(mem).filter(([, x]) => Date.now() - x?.at < KEEP).sort((a, b) => b[1].at - a[1].at).slice(0, 60);
    mem = Object.fromEntries(list);
    try { localStorage.setItem(STORE, JSON.stringify(mem)); } catch { /* 저장 못 해도 이 화면에서는 씀 */ }
    return v;
  }
  const recall = key => Date.now() - (mem[key]?.at || 0) < KEEP ? mem[key].v : null;

  async function call(path, params) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(API + path + '?' + new URLSearchParams(params), { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw Error(r.status === 429 ? 'limit' : 'http');
      return await r.json();
    } finally { clearTimeout(tm); }
  }

  const paperKeys = k => isPaper(k) ? [k] : linked(k).find(([label]) => label === '논문·학회 발표')?.[1] || [];

  /* 논문 → 연구 주제. OpenAlex 번호, DOI, PMID 순으로 하나만 써서 찾음 */
  async function topicsOf(k) {
    const old = recall('p' + k); if (old) return old;
    const keys = paperKeys(k).slice(0, MAX_PAPERS), ids = { openalex: new Set(), doi: new Set(), pmid: new Set() };
    await fetchKeys(keys);
    for (const pk of keys) {
      const p = pData(pk); await cachedCount(p);
      if (p.retracted) continue;
      const w = p.wid || String(p.cite?.url || '').match(/openalex\.org\/(W\d+)/)?.[1];
      if (w) ids.openalex.add(w);
      else if (p.doi && !/[,|\s]/.test(p.doi)) ids.doi.add(p.doi);
      else if (p.pmid) ids.pmid.add(p.pmid);
    }
    const jobs = Object.entries(ids).filter(([, s]) => s.size);
    const got = (await Promise.all(jobs.map(([name, s]) => call('works', { filter: name + ':' + [...s].join('|'), select: 'id,primary_topic', per_page: 100 })))).flatMap(x => x.results || []);
    const seen = new Set(), topics = {};
    let n = 0;
    for (const w of got) {
      if (seen.has(w.id) || !w.primary_topic) continue;
      seen.add(w.id); n++;
      const t = w.primary_topic, id = tail(t.id);
      (topics[id] ??= { id, name: t.display_name, field: FIELDS[tail(t.field?.id)] || t.field?.display_name || '', n: 0 }).n++;
    }
    const out = { n, list: Object.values(topics).sort((a, b) => b.n - a.n).slice(0, 3) };
    return n ? remember('p' + k, out) : out; // 못 찾은 결과는 저장하지 않고 다음에 다시 찾음
  }

  async function trendOf(id) {
    const old = recall(id); if (old) return old;
    const y = thisYear(), base = 'primary_topic.id:' + id, kr = ',institutions.country_code:KR';
    const [world, korea, orgs] = await Promise.all([
      call('works', { filter: `${base},publication_year:${y - 10}-${y}`, group_by: 'publication_year' }),
      call('works', { filter: `${base}${kr},publication_year:${y - 10}-${y}`, group_by: 'publication_year' }),
      call('works', { filter: `${base}${kr},publication_year:${y - 4}-${y}`, group_by: 'institutions.id' })
    ]);
    const years = Array.from({ length: 11 }, (_, i) => y - 10 + i);
    const line = r => { const m = Object.fromEntries((r.group_by || []).map(g => [g.key, g.count])); return years.map(v => m[v] || 0); };
    /* 공동 연구한 해외 기관이 섞이므로 한국 기관만 남김 */
    const top = (orgs.group_by || []).filter(g => /\/I\d+$/.test(g.key)).slice(0, 60);
    let list = [];
    if (top.length) {
      const home = new Set(((await call('institutions', { filter: 'openalex:' + top.map(g => tail(g.key)).join('|') + ',country_code:KR', select: 'id', per_page: 100 })).results || []).map(x => tail(x.id)));
      list = top.filter(g => home.has(tail(g.key))).slice(0, 8).map(g => ({ name: ORG[tail(g.key).slice(1)] || g.key_display_name, n: g.count }));
    }
    return remember(id, { years, world: line(world), korea: line(korea), orgs: list, day: shortDate() });
  }

  /* 막대 차트. 한국과 세계는 규모가 달라 축을 섞지 않고 따로 그림. 올해는 집계 중이라 빈 막대로 표시 */
  function bars(title, years, vals) {
    const W = 330, H = 178, T = 24, B = 26, max = Math.max(1, ...vals), step = W / years.length, bw = step - 8, h = v => (H - T - B) * v / max;
    const last = years.length - 1, peak = vals.indexOf(Math.max(...vals)), show = new Set([0, peak, last - 1, last]);
    if (peak !== last && Math.abs(peak - last) === 1) show.delete(last - 1), show.add(peak);
    if (max >= 1000) for (const i of [last - 1, 1]) if (show.has(i) && i !== peak && (show.has(i + 1) || show.has(i - 1))) show.delete(i);
    return `<figure><figcaption>${title}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title + '. ' + years.map((y, i) => y + '년 ' + fmt(vals[i]) + '편').join(', '))}">
     <line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" class="ax"/>
     ${years.map((y, i) => { const x = i * step + 4, t = H - B - h(vals[i]), r = Math.min(3, h(vals[i]));
       return `<g><title>${y}년 ${fmt(vals[i])}편${i === last ? ' (집계 중)' : ''}</title><rect x="${i * step}" y="0" width="${step}" height="${H}" fill="transparent"/>
       ${vals[i] ? `<path class="${i === last ? 'part' : 'bar'}" d="M${x} ${H - B}V${t + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${H - B}Z"/>` : ''}
       ${show.has(i) ? `<text x="${x + bw / 2}" y="${t - 6}" class="v">${fmt(vals[i])}</text>` : ''}
       ${i % 2 === 0 ? `<text x="${x + bw / 2}" y="${H - 8}">${y}</text>` : ''}</g>`; }).join('')}</svg></figure>`;
  }
  /* 올해를 뺀 최근 3년과 그 앞 3년 비교. 편수가 적으면 비율을 말하지 않음 */
  function change(name, vals) {
    const e = vals.length - 1, sum = (a, b) => vals.slice(a, b).reduce((x, y) => x + y, 0), a = sum(e - 6, e - 3), b = sum(e - 3, e);
    if (a < 20) return `<b>${name}</b> ${fmt(a)}편 → ${fmt(b)}편 <small>편수가 적어 비율은 계산하지 않았어요</small>`;
    const p = Math.round((b - a) / a * 100);
    return `<b>${name}</b> ${fmt(a)}편 → ${fmt(b)}편 <strong>${Math.abs(p) < 5 ? '비슷해요' : Math.abs(p) + '% ' + (p > 0 ? '늘었어요' : '줄었어요')}</strong>`;
  }

  function view(t, d, set, lab) {
    const y = d.years.at(-1), max = Math.max(1, ...d.orgs.map(o => o.n));
    return `${set.list.length > 1 ? `<div class="row lcf-pick" role="group" aria-label="연구 주제 고르기">${set.list.map((x, i) => `<button type="button" class="btn" aria-pressed="${x.id === t.id}" onclick="LCField.pick(${i})">${esc(x.name)} · ${x.n}편</button>`).join('')}</div>` : ''}
     <p class="lcf-topic"><b lang="en">${esc(t.name)}</b><small>${esc(t.field)}${lab ? ` · 확인한 논문 ${fmt(set.n)}편 중 ${fmt(t.n)}편의 주제` : ' · 이 논문의 주제'}</small></p>
     <ul class="lcf-sum"><li>${change('한국', d.korea)}</li><li>${change('세계', d.world)}</li></ul>
     <p class="hint">${y - 6}~${y - 4}년과 ${y - 3}~${y - 1}년 논문 수를 비교했어요.</p>
     <div class="lcf-charts">${bars('한국 기관이 참여한 논문', d.years, d.korea)}${bars('세계 전체 논문', d.years, d.world)}</div>
     <p class="hint">두 그래프는 눈금이 서로 달라요. 빈 막대인 ${y}년은 아직 집계 중이에요.</p>
     ${d.orgs.length ? `<h4>이 주제를 많이 연구한 국내 기관 <small>${y - 4}~${y}년</small></h4><ol class="lcf-orgs">${d.orgs.map(o => `<li><span>${esc(o.name)}</span><i style="--w:${(o.n / max * 100).toFixed(1)}%"></i><b>${fmt(o.n)}편</b>${T[7]?.some(r => r[0] === o.name) ? `<button type="button" class="btn" data-s="${esc(o.name)}" onclick="schoolSearch('labs',this.dataset.s)" aria-label="${esc(o.name)} 연구실 보기">연구실 보기</button>` : '<em></em>'}</li>`).join('')}</ol>` : '<p class="muted">최근 5년 동안 이 주제로 확인된 국내 기관이 없어요.</p>'}
     <details class="lcf-table"><summary>연도별 숫자 보기${ico('chevron-down', 16)}</summary><table><thead><tr><th scope="col">연도</th><th scope="col">한국</th><th scope="col">세계</th></tr></thead><tbody>${d.years.map((v, i) => `<tr><th scope="row">${v}</th><td>${fmt(d.korea[i])}</td><td>${fmt(d.world[i])}</td></tr>`).join('')}</tbody></table></details>
     <p class="hint">주제는 OpenAlex가 논문마다 자동으로 붙인 분류라 실제 연구 내용과 다를 수 있어요. 논문 수는 연구 규모를 보는 참고값이고, 연구실의 우열이나 진로 전망을 뜻하지 않아요. 한 논문에 여러 기관이 참여하면 기관마다 한 편으로 세요.<br>출처 ${safeLink('https://openalex.org/' + t.id, 'OpenAlex')} · ${esc(d.day)} 조회</p>`;
  }

  const box = () => document.getElementById('lcField');
  const say = (msg, retry) => { const el = box(); if (el) el.innerHTML = `<p class="muted">${msg}</p>${retry ? '<button type="button" class="btn" onclick="LCField.load()">다시 불러오기</button>' : ''}`; };

  async function run(i) {
    const k = stack.at(-1)?.k, my = ++serial, here = () => my === serial && box() && stack.at(-1)?.k === k;
    if (!k || !box()) return;
    if (!now || now.k !== k || i === undefined) say('OpenAlex에서 연구 주제를 찾고 있어요…');
    let set, t, d;
    try {
      set = await topicsOf(k); if (!here()) return;
      if (!set.list.length) return say('OpenAlex에서 이 자료의 논문을 찾지 못해 연구 주제 동향을 보여 드릴 수 없어요.');
      now = { k, set };
      t = set.list[i || 0]; d = await trendOf(t.id);
    } catch (e) {
      if (here()) say(e?.message === 'limit' ? 'OpenAlex의 무료 조회 한도에 걸렸어요. 잠시 후 다시 불러와 주세요. 계속 안 되면 내일 다시 열어 주세요.' : 'OpenAlex에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 불러와 주세요.', true);
      return;
    }
    if (!here()) return;
    box().innerHTML = view(t, d, set, !isPaper(k));
    if (i !== undefined) box().querySelectorAll('.lcf-pick button')[i]?.focus({ preventScroll: true });
  }
  return {
    slot: k => ok && paperKeys(k).length ? `<details class="lcf" ontoggle="if(this.open&&!this.dataset.on){this.dataset.on=1;LCField.load()}"><summary>연구 주제 동향 <small>최근 10년 논문 수와 국내 기관</small>${ico('chevron-down', 18)}</summary><div id="lcField" class="lcf-body" aria-live="polite"></div></details>` : '',
    load: () => run(), pick: i => run(i)
  };
})();
