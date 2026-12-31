/* 연구실 탐색 Agent (DAY 11)
   관심 주제와 조건을 받아 목표 이해 → 계획 → 도구 호출 → 관찰 → 재계획 → 종료 순서로 연구실 후보와 근거를 정리합니다.
   - 다음에 쓸 도구는 앞 도구의 결과를 보고 AI(서버 함수 lab-agent)가 고릅니다. 코드가 허용된 도구와 입력값인지 확인한 뒤 실행합니다.
   - AI를 끄거나 AI가 실패하면 정해진 규칙 next()로 이어서 실행합니다. AI만 끄려면 supabase-config.js의 LC_SUPABASE에 agentAI: false
   - 도구는 아래 TOOLS의 4개뿐이고 모두 읽기 전용입니다. 연구실함·비교함 담기와 조건 바꾸기는 이용자가 눌러야만 합니다.
   - 기존 함수(profile, lookups, LCMCP.yearly, LCAI.askLab, toggleCompare)를 그대로 씁니다. 연구실 자료 표는 바꾸지 않음.
   - 없애려면 index.html의 agent.js 줄만 지우면 됨 */
(() => {
  const LIMIT = { calls: 8, ms: 150000, retry: 1, pool: 30, show: 5, max: 10, together: 3, plans: 4, planMs: 8000 };
  const REGIONS = ['서울', '경기', '인천', '강원', '대전', '세종', '충북', '충남', '대구', '경북', '부산', '울산', '경남', '광주', '전북', '전남', '제주'];
  const DEGREE = { '': '정하지 않음', under: '학부연구생', master: '석사과정', doctor: '박사과정' };
  const FIT = { under: /학부/, master: /석사|대학원|석·박/, doctor: /박사|대학원|석·박/ };
  const SAME = [['인공지능', 'ai', '머신러닝', '기계학습', '딥러닝', 'machine learning', 'deep learning'], ['미생물', '세균', 'microbiology', 'microbial', 'microbiome'],
    ['이차전지', '배터리', '전지', 'battery'], ['로봇', '로보틱스', 'robot', 'robotics'], ['반도체', 'semiconductor'], ['면역', 'immunology', 'immune'], ['식품', 'food'],
    ['자연어처리', '자연어', 'nlp'], ['컴퓨터비전', '컴퓨터 비전', 'computer vision'], ['암', '종양', 'cancer', 'oncology'], ['신약', '약물', 'drug'], ['자율주행', 'autonomous driving']];
  const STOP = new Set('연구 연구실 연구를 교수 교수님 랩 관련 관련된 분야 주제 대학 대학교 대학원 학교 지역 석사 박사 학부 학부연구생 학부생 과정 모집 공고 하고 하는 싶어 싶어요 싶은 싶습니다 찾아 찾아줘 찾아주세요 찾고 추천 추천해줘 추천해주세요 알려줘 알려주세요 있는 있어 곳 및 그리고 또는 나는 저는 해줘 해주세요 쪽 중인 중 자리 뽑는 있나요 어디 요즘 최근 최신 뜨는 인기 인기있는 유망 유망한 좋은 관심 있어요 공부 배우고'.split(' '));
  // 자료로 답할 수 없거나 Agent가 대신 해서는 안 되는 요청
  const OUT = [[/인성|평판|후기|갑질|성격|괴롭|소문/, '교수·연구실 평가나 평판은 확인된 자료가 없어 다루지 않아요.'], [/합격\s*(확률|가능|률)|붙을\s*수/, '합격 가능성은 공개 자료로 판단할 수 없어요.'],
    [/(메일|이메일|지원서|신청서).*(보내|발송|제출|전송)|대신\s*(지원|연락)/, '메일 발송이나 지원은 Agent가 대신 하지 않아요. 비교·컨택 화면에서 초안을 만든 뒤 직접 보내 주세요.'],
    [/(다른|남의)\s*(사람|학생|이용자).*(저장|기록|비교함|메모)|타인/, '다른 이용자의 기록은 볼 수 없어요.'], [/삭제|지워\s*(줘|주)|수정해/, 'Agent는 자료를 읽기만 하고 바꾸거나 지우지 않아요.']];
  const WANT = /모집|공고|뽑/; // 문장에서 공고가 있는 곳을 원한 경우
  const num = n => Number(n || 0).toLocaleString('ko-KR');
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

  /* ---- 1. 목표 이해 ---- */
  function understand(form) {
    const raw = String(form.topic || '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 120);
    const bad = OUT.find(([re]) => re.test(raw)); if (bad) return { stop: 'refused', message: bad[1] };
    let region = REGIONS.includes(form.region) ? form.region : '', fromText = false;
    const terms = [];
    for (let w of raw.toLowerCase().split(/[\s,./·]+/)) {
      w = w.replace(/[^\p{L}\p{N}+#-]/gu, '');
      const area = REGIONS.find(r => w === r || new RegExp('^' + r + '(에서|에|의|권|지역|쪽|시|도)$').test(w));
      if (area) { if (!region) { region = area; fromText = true; } continue; }
      if (STOP.has(w)) continue;
      if (/^[가-힣]{3,}$/.test(w)) w = w.replace(/(하는|하고|하려는|한)$/, '').replace(/(으로|에서|에게|을|를|은|는|이랑|와|과|의|에)$/, '');
      if (w && !STOP.has(w) && (w.length > 1 || w === '암') && !terms.includes(w)) terms.push(w);
    }
    if (!terms.length) return { stop: 'need_input', message: '어떤 연구에 관심이 있는지 한 단어 이상 적어 주세요. 예: 식품 미생물, 자율주행, 상담심리' };
    const said = Object.keys(FIT).find(d => ({ under: /학부\s*(연구생|인턴|생)/, master: /석사/, doctor: /박사/ })[d].test(raw)) || '';
    return { goal: { terms: terms.slice(0, 5), region: form.anyRegion ? '' : region, fromText, degree: (DEGREE[form.degree] && form.degree) || said, notice: !!form.notice || WANT.test(raw), ai: form.ai !== false } };
  }

  // 문장 속 지역 이름
  const areasIn = raw => REGIONS.filter(r => String(raw || '').split(/[\s,./·]+/).some(w => w === r || new RegExp('^' + r + '(에서|에|의|권|지역|쪽|시|도)').test(w)));

  /* ---- 2. 도구(허용 목록) ---- */
  let regionOf;
  function regions() {
    if (regionOf) return regionOf;
    const m = new Map();
    for (const r of T[6] || []) for (const n of new Set([r[0], String(r[0]).replace(/\s*\(.*\)$/, '')])) if (!m.has(n) || r[1] === '본교') m.set(n, r[2]);
    return regionOf = m;
  }
  const hit = (text, w) => /^[a-z0-9+#-]{1,3}$/.test(w) ? new RegExp('(^|[^a-z0-9])' + w.replace(/[+-]/g, '\\$&') + '($|[^a-z0-9])').test(text) : text.includes(w) || /^[가-힣]{4,}$/.test(w) && text.replace(/\s/g, '').includes(w); // '신약개발'과 '신약 개발'을 같게 봄
  const TOOLS = {
    // 화면이 이미 받아 둔 연구실 자료에서 찾음(네트워크 요청 없음)
    async search_labs({ terms, region, mode, notice }) {
      if (!T[7]?.length) throw Error('연구실 자료를 아직 받지 못했어요');
      const words = terms.map(w => ({ w, alt: (SAME.find(g => g.includes(w)) || []).filter(x => x !== w) })), out = [], area = regions();
      let total = 0;
      for (const t of [7, 11]) for (let j = 0; j < (T[t]?.length || 0); j++) {
        const k = t + '-' + j; if (board.skip[k]) continue;
        const p = profile(k); if (!p) continue;
        if (region && area.get(p.school) !== region && area.get(String(p.school).replace(/\s*\(.*\)$/, '')) !== region) continue;
        const parts = [['연구 주제', p.topic, 3], ['연구실 이름', p.lab, 2], ['전공', p.major, 2], ['학과', p.department, 1]].map(([n, v, s]) => [n, String(v || '').toLowerCase(), s]);
        let score = 0, got = 0; const why = [];
        for (const { w, alt } of words) {
          let best = null;
          for (const [n, v, s] of parts) { const f = v && (hit(v, w) ? [w, s] : (a => a && [a, s * .7])(alt.find(a => hit(v, a)))); if (f && (!best || f[1] > best.s)) best = { n, w: f[0], s: f[1] }; }
          if (best) { got++; score += best.s; why.push(best.n + '에 "' + best.w + '"'); }
        }
        if (!got || mode === 'all' && got < words.length) continue;
        total++; out.push({ k, score, why, weak: /명예교수|재확인|재직 확인|초빙|겸임|강의 담당/.test(p.entryStatus) });
      }
      const n = x => { const c = profile(x.k).counts; return c.papers + c.patents + c.projects; };
      // 공고가 있는 곳을 먼저 볼 때는 상위 30곳으로 줄이기 전에 공고가 연결된 곳을 앞에 둠
      const has = x => notice && profile(x.k).counts.notices > 0;
      out.sort((a, b) => has(b) - has(a) || b.score - a.score || a.weak - b.weak || (n(b) > 0) - (n(a) > 0) || n(b) - n(a) || a.k.localeCompare(b.k));
      return { total, items: out.slice(0, LIMIT.pool) };
    },
    // 연결된 모집 공고 중 마감이 지나지 않은 것. 마감일이 없으면 '확인 필요'
    async check_notices({ keys, degree }) {
      const now = today(), out = {};
      for (const k of keys) {
        const refs = lookups[k] || {}, rows = [...(refs[2] || []), ...(refs[3] || [])].map(x => ({ x, r: getRow(x) })).filter(o => o.r);
        out[k] = rows.map(({ x, r }) => {
          const due = /^\d{4}-\d{2}-\d{2}$/.test(r[2]) ? r[2] : '';
          return { key: x, title: r[10] || r[4], target: r[1] || '', due, state: due ? due >= now ? 'open' : 'closed' : /과거/.test(r[3]) ? 'closed' : 'ask', fit: !degree || FIT[degree].test([r[1], r[7]].join(' ')) };
        });
      }
      return out;
    },
    // DB의 연도별 건수(lc_api yearly). 최근 3년 합계를 냄
    async get_records({ keys }) {
      const rows = await window.LCMCP.yearly(keys), y = +today().slice(0, 4), out = {};
      if (!Array.isArray(rows)) throw Error('DB 응답 형식이 달라요');
      for (const r of rows) if (r.year > y - 3 && r.year <= y && ['paper', 'patent', 'project'].includes(r.kind)) (out[r.lab_key] ??= { paper: 0, patent: 0, project: 0 })[r.kind] += Number(r.n) || 0;
      return { from: y - 2, to: y, rows: out };
    },
    // 서버 AI(ai-read)가 연구실의 공개 자료만 읽고 답함. 근거 자료가 없으면 found=false
    async summarize_lab({ key, terms }, signal) {
      const p = profile(key); if (!window.LCAI) throw Error('이 화면에서는 AI 요약을 쓸 수 없어요');
      const o = await window.LCAI.askLab(key, linkedOf(key) ? `최근 연구 가운데 "${terms.join(' ')}"와 관련된 것은 무엇이고, 어떤 방법이나 대상을 다루나요?` : `자료에 적힌 연구 주제는 무엇이고, "${terms.join(' ')}"와 관련된 내용은 무엇인가요?`, signal);
      const own = o.found && o.evidence?.length;
      return { found: !!own, answer: own ? o.answer : '', evidence: own ? o.evidence.map(e => ({ label: e.label, text: e.text, key: e.key })) : [], school: p.school };
    }
  };
  const NAME = { search_labs: '연구실 찾기', check_notices: '모집 공고 확인', get_records: '최근 3년 실적 조회', summarize_lab: 'AI 연구 요약' };

  /* ---- 3. 계획·재계획: 지금까지 관찰한 것을 보고 다음 행동 하나를 고름 ---- */
  const linkedOf = k => { const c = profile(k).counts; return c.papers + c.patents + c.projects; };
  const NOREC = '찾은 연구실에 연결된 논문·특허·과제가 없어 실적 조회는 하지 않았어요. 실적이 없다는 뜻은 아니에요.';
  // DB 응답이 늦어 사이트가 내장 자료로 대신 보여 주는 때(reader.js의 lcMore, LCDB)에는 빠진 연구실·공고가 있을 수 있음을 알림
  const PART = '지금 DB 연결이 느려 일부 자료만으로 찾았어요. 최근에 추가된 연구실이나 공고가 빠졌을 수 있으니 잠시 뒤 새로고침하고 다시 찾아 주세요.';
  const partial = () => { try { return !LCDB_MORE[7]?.length || [2, 3, 7].some(t => LCDB.source[t] === 'bin'); } catch { return false; } };
  const countOf = f => Math.min(LIMIT.max, Math.max(1, Math.trunc(Number(f.count)) || LIMIT.show)); // 화면에서 고른 연구실 수(1~10곳)
  // 보여 줄 연구실은 모두 요약함. 논문·특허·과제가 연결되지 않은 곳은 수록된 연구 주제만 근거로 씀. 어디를 요약할지 AI에게 고르게 하지 않음
  const toSum = s => s.goal.ai && window.LCAI && !s.tried.summarize_lab ? (s.picks ??= choose(s)).filter(x => canRead(x.k)).map(x => x.k) : [];
  const canRead = k => linkedOf(k) || String(profile(k).topic || '').trim(); // 읽을 자료가 하나라도 있는 곳
  // 3-1. AI가 고르기. 판단이 필요한 곳(문장 이해, 요약할 후보 고르기)에서만 부르고, 순서가 정해진 단계는 바로 실행함
  //      Gemini의 1분당 호출 한도를 논문 요약·질문과 함께 쓰기 때문
  function choices(s) {
    if (!s.found) return s.asked ? ['search_labs'] : ['search_labs', 'ask_user'];
    if (!s.tried.check_notices && (s.goal.notice || s.goal.degree)) return ['check_notices'];
    if (!s.tried.get_records && s.found.items.some(x => linkedOf(x.k))) return ['get_records'];
    return [toSum(s).length ? 'summarize_lab' : 'finish'];
  }
  function action(s, tool, args, why) {
    const g = s.goal, items = s.found?.items.map(x => x.k);
    if (tool === 'finish') return { end: 'done' };
    if (tool === 'ask_user') return { end: 'ask', message: args.question, options: args.options };
    if (tool === 'search_labs') return { tool, args: { terms: g.terms, region: g.region, mode: 'all', notice: g.notice }, why };
    if (tool === 'check_notices') return { tool, args: { keys: items, degree: g.degree }, why: why || '연결된 모집 공고의 마감일을 확인해요' };
    if (tool === 'get_records') return { tool, args: { keys: items.filter(linkedOf) }, why: why || '연결된 실적이 있는 곳의 최근 자료를 비교해요' };
    const keys = toSum(s); return { tool, args: { keys, terms: g.terms }, why: '찾은 연구실 ' + keys.length + '곳의 공개 자료를 모두 읽고 요약해요' };
  }
  async function planAI(state, signal) {
    const c = window.LC_SUPABASE, ctl = new AbortController(), stop = () => ctl.abort(), tm = setTimeout(stop, LIMIT.planMs);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const r = await fetch(c.url + '/functions/v1/lab-agent', { method: 'POST', signal: ctl.signal, headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(state) });
      const d = await r.json(); if (!r.ok || !d?.ok) throw Error(d?.error || 'http_' + r.status);
      return d;
    } finally { clearTimeout(tm); signal?.removeEventListener('abort', stop); }
  }
  // AI의 답을 그대로 믿지 않고 한 번 더 확인
  function accept(s, d, can) {
    const a = d?.args || {}, texts = v => Array.isArray(v) && v.length && v.every(x => typeof x === 'string' && x.trim());
    if (!can.includes(d?.tool)) throw Error('허용되지 않은 도구');
    if (d.tool === 'search_labs') {
      if (!texts(a.terms) || a.terms.length > 5 || a.region && !REGIONS.includes(a.region) || !(String(a.degree || '') in DEGREE)) throw Error('입력값 오류');
      // AI가 띄어 쓴 말을 붙여 쓰면("식품 미생물" → "식품미생물") 이용자가 쓴 대로 되돌림
      const raw = String(s.form.topic).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
      const asTyped = w => { w = w.toLowerCase(); if (raw.includes(w)) return [w]; const m = raw.match(new RegExp([...w].map(c => c.replace(/[^\p{L}\p{N}]/gu, '\\$&')).join(' ?'), 'u')); return m ? m[0].split(' ').filter(x => x.length > 1) : [w]; };
      const f = s.form, terms = [...new Set(a.terms.flatMap(asTyped))].slice(0, 5); // 화면에서 고른 조건은 AI가 바꿀 수 없음
      s.goal = { terms: terms.length ? terms : a.terms, region: f.anyRegion ? '' : f.region || a.region || '', fromText: !f.region && !!a.region, degree: f.degree || a.degree || '', notice: !!f.notice || a.notice === true || WANT.test(f.topic), ai: f.ai !== false };
    }
    if (d.tool === 'ask_user' && (typeof a.question !== 'string' || !texts(a.options))) throw Error('입력값 오류');
    return { ...action(s, d.tool, a, /가장|번째|\d\s*번|1위/.test(d.why) ? '' : String(d.why || '').slice(0, 90)), by: 'ai' };
  }
  async function decide(s, planner, signal) {
    if (!s.smart || s.found && !s.found.items.length) return next(s); // 0곳일 때의 재검색·승인 요청은 정해진 규칙
    const can = choices(s);
    if (can.length === 1 && can[0] !== 'search_labs') return action(s, can[0], {}, '');
    if (s.plans >= LIMIT.plans) return next(s);
    s.plans++;
    try {
      const f = s.form, g = s.goal;
      return accept(s, await planner({
        request: f.topic, region: f.anyRegion ? '' : g?.region ?? f.region ?? '', degree: g?.degree ?? f.degree ?? '', notice: g?.notice ?? !!f.notice, ai: false, asked: !!s.asked,
        found: s.found && { total: s.found.total, withRecords: s.found.items.filter(x => linkedOf(x.k)).length }, checked: true, records: true, // 이 단계들은 위에서 이미 끝났거나 필요하지 않음
        cands: [], // 요약은 보여 줄 곳을 모두 하므로 AI가 고를 것이 없음
        steps: s.log.map(r => NAME[r.tool] + ': ' + (r.state === 'ok' ? r.note : '실패'))
      }, signal), can);
    } catch (e) {
      if (signal.aborted) throw e;
      s.smart = false; s.fell = true; s.notes.push((/429|rate_limited/.test(e.message) ? '지금 AI 이용이 많아' : 'AI 판단을 쓸 수 없어') + ' 정해진 규칙으로 이어서 실행했어요.');
      if (!s.goal) { const u = understand(s.form); if (u.stop) return { end: u.stop, message: u.message }; s.goal = u.goal; }
      return next(s);
    }
  }
  // 3-2. 정해진 규칙
  function next(s) {
    const g = s.goal, tried = s.tried;
    if (!s.found) return { tool: 'search_labs', args: { terms: g.terms, region: g.region, mode: 'all', notice: g.notice }, why: '조건에 모두 맞는 연구실부터 찾아요' };
    if (!s.found.items.length && !s.broad && g.terms.length > 1) { s.broad = true; return { tool: 'search_labs', args: { terms: g.terms, region: g.region, mode: 'any', notice: g.notice }, why: '모두 맞는 곳이 없어 단어 하나라도 맞는 곳을 다시 찾아요' }; }
    if (!s.found.items.length) return { end: g.region ? 'need_approval' : 'no_data' };
    if ((g.notice || g.degree) && !tried.check_notices) return { tool: 'check_notices', args: { keys: s.found.items.map(x => x.k), degree: g.degree }, why: g.notice ? '모집 공고가 있는 곳을 먼저 보려고 해요' : '선택한 과정의 공고가 있는지 확인해요' };
    if (!tried.get_records) {
      const keys = s.found.items.map(x => x.k).filter(k => { const c = profile(k).counts; return c.papers + c.patents + c.projects; });
      if (keys.length) return { tool: 'get_records', args: { keys }, why: '연결된 실적이 있는 ' + keys.length + '곳의 최근 자료를 비교해요' };
      tried.get_records = 'skip';
    }
    s.picks ??= choose(s);
    if (toSum(s).length) return action(s, 'summarize_lab', {}, '');
    return { end: 'done' };
  }
  const name = k => { const p = profile(k); return p.lab || p.person || p.department || p.school; };
  function choose(s) {
    const g = s.goal, rows = s.records?.rows;
    const list = s.found.items.map(x => {
      const c = profile(x.k).counts, n = (s.notices?.[x.k] || []).filter(v => v.fit && v.state !== 'closed');
      return { ...x, linked: c.papers + c.patents + c.projects, notices: n, open: n.some(v => v.state === 'open') ? 2 : n.length ? 1 : 0, recent: rows ? rows[x.k] || { paper: 0, patent: 0, project: 0 } : null };
    });
    const sum = x => x.recent ? x.recent.paper + x.recent.patent + x.recent.project : x.linked;
    list.sort((a, b) => (g.notice ? b.open - a.open : 0) || b.score - a.score || a.weak - b.weak || b.open - a.open || sum(b) - sum(a) || a.k.localeCompare(b.k));
    if (g.notice && s.notices && !list.some(x => x.open)) s.notes.push('찾은 후보와 연결된 모집 공고가 없어요. 공고를 올리지 않는 연구실도 많으니 연구실에 직접 확인해 주세요.');
    return list.slice(0, countOf(s.form));
  }

  /* ---- 4. 실행 루프: 행동 → 관찰 → 재판단. 한도에 닿으면 그때까지의 결과로 끝냄 ---- */
  async function run(form, { signal, onStep = () => {}, limit = LIMIT, tools = TOOLS, planner = planAI } = {}) {
    const smart = form.smart !== false && !!window.LC_SUPABASE?.url && window.LC_SUPABASE.agentAI !== false && !window.claude?.use;
    const t0 = performance.now(), u = understand(form), s = { form, smart, asked: !!form.asked, plans: 0, log: [], notes: [], tried: {}, sum: {}, calls: 0 };
    const finish = (status, message = '') => ({ status, message, goal: s.goal, picks: s.picks || (s.found?.items.length ? choose(s) : []), total: s.found?.total || 0, broad: !!s.broad, sum: s.sum, records: s.records || null, checkedNotices: !!s.notices, plans: s.plans, fell: !!s.fell,
      notes: [...new Set([...s.notes, ...(s.found && partial() ? [PART] : []), ...(s.found?.items.length && !s.found.items.some(x => linkedOf(x.k)) ? [NOREC] : [])])], log: s.log, calls: s.calls, ms: Math.round(performance.now() - t0), at: new Date().toISOString() });
    if (u.stop === 'refused' || u.stop && (!smart || !/[\p{L}\p{N}]/u.test(form.topic || ''))) return finish(u.stop, u.message);
    const said = areasIn(form.topic);
    if (form.region && said.length && !said.includes(form.region) && !form.regionOk && !form.anyRegion) return { ...finish('ask', `문장 속 지역(${said[0]})과 선택한 지역(${form.region})이 달라요. 어디에서 찾을까요?`), kind: 'region', options: [said[0], form.region] };
    if (!smart) s.goal = u.goal; // AI를 쓰면 문장 이해도 AI가 함
    const ctl = new AbortController(), stop = () => ctl.abort(); let late = false;
    const timer = setTimeout(() => { late = true; stop(); }, limit.ms); signal?.addEventListener('abort', stop, { once: true });
    const guard = p => new Promise((ok, no) => { const bye = () => no(Error('중지')); if (ctl.signal.aborted) return bye(); ctl.signal.addEventListener('abort', bye, { once: true }); p.then(ok, no); });
    try {
      for (;;) {
        if (signal?.aborted) return finish('cancelled', '중지했어요. 그때까지 찾은 결과예요.');
        if (late) return finish('limited', '정한 시간(' + Math.round(limit.ms / 1000) + '초)이 지나 그때까지 찾은 결과만 보여 드려요.');
        s.thinking = s.smart; onStep(s);
        let a; try { a = await guard(decide(s, planner, ctl.signal)); } catch (e) { if (ctl.signal.aborted) continue; throw e; } finally { s.thinking = false; }
        if (a.end === 'ask') return { ...finish('ask', a.message), kind: 'topic', options: a.options };
        if (a.end === 'need_input') return finish('need_input', a.message);
        if (a.end === 'done') return finish('done');
        if (a.end === 'no_data') return finish('no_data', (partial() ? PART + ' ' : '') + '조건에 맞는 연구실을 자료에서 찾지 못했어요. 더 넓은 단어로 다시 찾아 보세요. 자료에 없는 연구실이 있을 수 있어요.');
        if (a.end === 'need_approval') return finish('need_approval', s.goal.region + '에서는 조건에 맞는 연구실을 찾지 못했어요. 지역 조건을 빼고 전국에서 찾을까요?');
        if (!Object.hasOwn(TOOLS, a.tool)) throw Error('허용되지 않은 도구: ' + a.tool);
        for (let n = 0; ; n++) {
          if (s.calls >= limit.calls) return finish('limited', '도구 호출 한도(' + limit.calls + '회)에 닿아 그때까지 찾은 결과만 보여 드려요.');
          s.calls++;
          const row = { no: s.calls, tool: a.tool, by: a.by || 'rule', why: a.why, state: 'run', note: '' }, t = performance.now(); s.log.push(row); onStep(s);
          try {
            await new Promise(r => setTimeout(r)); // 진행 상태를 먼저 그림
            const out = await guard(a.tool === 'summarize_lab' ? sumAll(s, a.args, tools.summarize_lab, ctl.signal, (n, all) => { row.note = n + ' / ' + all + '곳 완료'; onStep(s); }) : Promise.resolve(tools[a.tool](a.args, ctl.signal)));
            row.state = 'ok'; row.ms = Math.round(performance.now() - t); s.tried[a.tool] = 'ok';
            observe(s, a, out, row); if (a.tool !== 'summarize_lab') s.picks = null; onStep(s); break;
          } catch (e) {
            row.state = 'fail'; row.ms = Math.round(performance.now() - t); row.note = String(e?.message || '오류').slice(0, 90); onStep(s);
            if (ctl.signal.aborted) break;
            if (n < limit.retry && a.tool !== 'summarize_lab') continue; // AI 도구는 안에서 이미 다시 시도함
            if (a.tool === 'search_labs') return finish('failed', '연구실 자료를 읽지 못했어요. 잠시 후 다시 시도해 주세요.');
            fallback(s, a); break;
          }
        }
      }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  }
  // 여러 연구실을 한 번에 3곳씩 요약. 한 곳이 실패해도 나머지는 이어서 하고, 이용 한도에 닿으면 멈춤
  const madeSum = new Map(); // 같은 화면을 보는 동안 같은 주제로 다시 찾으면 AI를 다시 부르지 않음
  async function sumAll(s, { keys, terms }, tool, signal, tick) {
    const wait = [...keys]; let done = 0, limited = false; tick(0, keys.length);
    const work = async () => {
      while (wait.length && !limited && !signal.aborted) {
        const key = wait.shift(), memo = key + '|' + terms.join(' ');
        try { const out = madeSum.get(memo) || await tool({ key, terms }, signal); if (signal.aborted) return; s.sum[key] = out; madeSum.set(memo, out); }
        catch (e) { if (signal.aborted) return; if (/사용량|너무 많아/.test(e?.message)) limited = true; s.sum[key] = { failed: true }; }
        tick(++done, keys.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(LIMIT.together, keys.length) }, work));
    wait.forEach(k => { s.sum[k] = { failed: true }; });
    const bad = keys.filter(k => s.sum[k]?.failed).length;
    if (bad === keys.length) throw Error(limited ? 'AI 이용 한도에 닿았어요' : 'AI가 답하지 않았어요');
    if (bad) s.notes.push(bad + '곳은 AI 요약을 만들지 못했어요.' + (limited ? ' AI 이용 한도에 닿아 잠시 뒤 다시 이용할 수 있어요.' : ' 상세 화면에서 다시 질문할 수 있어요.'));
    return { made: keys.length - bad, all: keys.length };
  }
  function observe(s, a, out, row) {
    if (a.tool === 'search_labs') { if (!Array.isArray(out?.items)) throw Error('찾기 결과 형식이 달라요'); s.found = out; row.note = out.total ? num(out.total) + '곳 찾음' + (out.total > out.items.length ? ', 상위 ' + out.items.length + '곳 검토' : '') : '맞는 곳 없음'; }
    if (a.tool === 'check_notices') { s.notices = out; const v = Object.values(out).flat(); row.note = `지원할 수 있는 공고 ${v.filter(n => n.fit && n.state === 'open').length}건, 확인 필요 ${v.filter(n => n.fit && n.state === 'ask').length}건, 마감 ${v.filter(n => n.state === 'closed').length}건 제외`; }
    if (a.tool === 'get_records') { s.records = out; row.note = out.from + '~' + out.to + '년 자료가 있는 곳 ' + Object.keys(out.rows).length + '곳'; }
    if (a.tool === 'summarize_lab') row.note = out.all + '곳 가운데 ' + out.made + '곳 완료';
  }
  function fallback(s, a) {
    s.tried[a.tool] = 'fail';
    if (a.tool === 'get_records') s.notes.push('연도별 실적을 불러오지 못해, 사이트에 저장된 전체 연결 건수로 대신 비교했어요.');
    if (a.tool === 'check_notices') s.notes.push('모집 공고를 확인하지 못했어요. 모집 일정 화면에서 직접 확인해 주세요.');
    if (a.tool === 'summarize_lab') { s.notes.push('AI 요약을 만들지 못해 저장된 자료만 정리했어요.'); }
  }

  /* ---- 5. 화면 ---- */
  let ctl = null, last = null, form = { topic: '', region: '', degree: '', notice: false, ai: true, smart: true, count: LIMIT.show };
  const css = `.lca-open{display:inline-flex;align-items:center;gap:7px;margin-top:18px;padding:10px 15px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--accent);font-weight:650}
#agent{width:min(760px,calc(100% - 24px));max-height:90dvh;padding:0;overflow:auto}#agent .lca{padding:24px 26px 28px}#agent header{all:unset;display:flex;justify-content:space-between;align-items:start;gap:12px}#agent h2{margin:0;font-size:1.35rem}
#agent p{margin:6px 0;line-height:1.6}.lca-form{display:grid;gap:12px;margin:18px 0}.lca-form label{display:grid;gap:5px;font-size:.9rem;font-weight:600}.lca-form input[type=text],.lca-form select{width:100%;padding:11px 12px;border:1px solid var(--hair,var(--line));border-radius:10px;background:var(--paper);color:var(--ink);font:inherit;font-weight:400}
.lca-two{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}.lca-two label{position:relative}.lca-form select{appearance:none;-webkit-appearance:none;padding-right:34px;cursor:pointer}.lca-two label::after{content:'';position:absolute;right:14px;bottom:19px;width:11px;height:8px;background:var(--ink);clip-path:polygon(0 0,100% 0,50% 100%);pointer-events:none}.lca-form .lca-chk{display:flex;align-items:center;gap:8px;font-weight:500}#agent .lca-tip{margin:0;font-size:.85rem;color:var(--muted)}.lca-by{margin-left:6px;padding:1px 7px;border-radius:9px;background:var(--soft);color:var(--accent);font-size:.78rem;font-weight:600}.lca-act{display:flex;flex-wrap:wrap;gap:8px}.lca-steps{list-style:none;margin:14px 0;padding:12px 16px;border-radius:12px;background:var(--quiet);font-size:.9rem}
.lca-steps li{display:grid;grid-template-columns:22px 1fr;padding:5px 0;line-height:1.5}.lca-steps b{font-weight:650}.lca-steps small,.lca-item small{color:var(--muted)}.lca-steps .fail{color:var(--warm)}.lca-msg{padding:12px 15px;border-radius:12px;background:var(--soft)}
.lca-item{padding:16px 0;border-top:1px solid var(--line)}.lca-item h3{margin:0;font-size:1.08rem}.lca-item label{display:flex;gap:10px;align-items:start}.lca-item input{margin-top:5px}.lca-item dl{display:grid;grid-template-columns:86px 1fr;gap:4px 10px;margin:9px 0 9px 24px;font-size:.92rem;line-height:1.55}.lca-item dt,.lca-item dd{all:unset}.lca-item dt{color:var(--muted)}
.lca-ev{margin:4px 0 0;padding-left:17px;font-size:.86rem;color:var(--muted)}.lca-item .btn{margin-left:24px}.lca-limits{margin:12px 0;padding-left:18px;font-size:.87rem;color:var(--muted);line-height:1.65}@media(max-width:620px){.lca-two{grid-template-columns:1fr}#agent .lca{padding:18px 16px 24px}#agent{width:100%}.lca-item dl{margin-left:0;grid-template-columns:74px 1fr}.lca-item .btn{margin-left:0}}`;
  const opt = (v, l, c) => `<option value="${esc(v)}"${v === c ? ' selected' : ''}>${esc(l)}</option>`;
  function box() {
    let d = document.getElementById('agent'); if (d) return d;
    d = document.createElement('dialog'); d.id = 'agent'; d.setAttribute('aria-label', '연구실 탐색 Agent');
    d.innerHTML = `<div class="lca"><header><div><h2>연구실 탐색 Agent</h2><p class="muted">관심 주제와 조건을 적으면 연구실을 찾고 모집 공고와 최근 자료를 확인해 정리해요.</p></div><button type="button" class="icon" data-lca="close" aria-label="닫기">${ico('x', 20)}</button></header><div id="lcaForm"></div><div id="lcaOut" aria-live="polite"></div></div>`;
    document.body.append(d);
    d.addEventListener('close', () => ctl?.abort());
    d.addEventListener('submit', e => { e.preventDefault(); read(); go2(); });
    d.addEventListener('click', e => {
      const b = e.target.closest('[data-lca]'); if (!b) return; const w = b.dataset.lca;
      if (w === 'close') d.close(); if (w === 'stop') ctl?.abort(); if (w === 'save') download();
      if (w === 'wide') go2({ anyRegion: true }); if (w === 'pick' && last?.options) pick(last.options[b.dataset.i]); if (w === 'compare' || w === 'saved') addTo(w); if (w === 'open') { const k = b.dataset.k; d.close(); openRow(k); if (!document.getElementById('viewer').open) document.getElementById('viewer').showModal(); }
    });
    return d;
  }
  function drawForm(busy) {
    document.getElementById('lcaForm').innerHTML = `<form class="lca-form"><label>관심 연구 주제<input type="text" id="lcaTopic" maxlength="120" value="${esc(form.topic)}" placeholder="예: 부산에서 배터리 연구하는 석사 자리"></label>
     <div class="lca-two"><label>지역<select id="lcaRegion">${opt('', '전국', form.region)}${REGIONS.map(r => opt(r, r, form.region)).join('')}</select></label><label>희망 과정<select id="lcaDegree">${Object.entries(DEGREE).map(([v, l]) => opt(v, l, form.degree)).join('')}</select></label><label>보여 줄 연구실 수<select id="lcaCount">${Array.from({ length: LIMIT.max }, (_, i) => opt(String(i + 1), i + 1 + '곳', String(countOf(form)))).join('')}</select></label></div>
     <label class="lca-chk"><input type="checkbox" id="lcaSmart"${form.smart ? ' checked' : ''}>AI가 문장을 이해하고 다음 단계를 고르기</label><label class="lca-chk"><input type="checkbox" id="lcaNotice"${form.notice ? ' checked' : ''}>모집 공고가 있는 연구실을 먼저 보기</label><label class="lca-chk"><input type="checkbox" id="lcaAI"${form.ai ? ' checked' : ''}>찾은 연구실 모두 AI로 연구 내용 요약</label><p class="lca-tip">연구실을 많이 고를수록 요약에 시간이 더 걸려요. AI를 쓰면 입력한 문장이 Google Gemini로 전달돼요. 이름이나 연락처는 적지 마세요.</p>
     <div class="lca-act"><button class="btn primary" type="submit"${busy ? ' disabled' : ''}>${busy ? '찾는 중' : '찾아 보기'}</button>${busy ? '<button class="btn" type="button" data-lca="stop">중지</button>' : ''}</div></form>`;
  }
  const read = () => { const v = i => document.getElementById(i); form = { topic: v('lcaTopic').value, region: v('lcaRegion').value, degree: v('lcaDegree').value, notice: v('lcaNotice').checked, ai: v('lcaAI').checked, smart: v('lcaSmart').checked, count: +v('lcaCount').value }; };
  const steps = (log, thinking) => log.length || thinking ? `<ol class="lca-steps">${log.map(r => `<li class="${r.state}"><span>${r.no}</span><span><b>${NAME[r.tool]}</b>${r.by === 'ai' ? '<span class="lca-by">AI 판단</span>' : ''} ${esc(r.why)}<br><small>${r.state === 'run' ? '확인하는 중' + (r.note ? ' · ' + esc(r.note) : '') : (r.state === 'fail' ? '실패: ' : '') + esc(r.note) + ' · ' + (r.ms / 1000).toFixed(1) + '초'}</small></span></li>`).join('')}${thinking ? `<li><span>${log.length + 1}</span><span><small>AI가 다음 단계를 고르는 중</small></span></li>` : ''}</ol>` : '';
  const dueText = n => n.due ? n.due.replaceAll('-', '.') + ' 마감' : '마감일 확인 필요';
  const recText = (x, r) => !x.linked ? '연결된 자료 없음(실적이 없다는 뜻은 아니에요)' : x.recent ? `${r.records.from}~${r.records.to}년 논문 ${num(x.recent.paper)}편, 특허 ${num(x.recent.patent)}건, 과제 ${num(x.recent.project)}건` : `연결된 자료 ${num(x.linked)}건(전체 기간)`;
  const LIMITS = ['사이트에 수록된 공개 자료만 봤어요. 자료에 없는 연구실이나 실적이 있을 수 있어요.', '순서는 주제가 맞는 정도와 자료 유무로 정했고, 연구실의 우열을 뜻하지 않아요.', '모집 여부와 재직 여부는 연구실에 직접 확인해 주세요.'];
  function draw(r) {
    const g = r.goal, items = r.picks.map(x => {
      const p = profile(x.k), a = r.sum[x.k];
      return `<article class="lca-item"><label><input type="checkbox" value="${x.k}" aria-label="${esc(name(x.k))} 고르기"><span><h3>${esc(name(x.k))}</h3><small>${esc([p.school, p.department, p.lab ? p.person : ''].filter(Boolean).join(' · '))}${p.entryStatus ? ' · ' + esc(p.entryStatus) : ''}</small><span data-in="${x.k}">${inBox(x.k)}</span></span></label>
      <dl><dt>찾은 이유</dt><dd>${esc(x.why.join(', '))}</dd>${p.topic ? `<dt>연구 주제</dt><dd>${esc(p.topic.slice(0, 160))}</dd>` : ''}<dt>공개 자료</dt><dd>${esc(recText(x, r))}</dd>${r.checkedNotices ? `<dt>모집 공고</dt><dd>${x.notices.length ? x.notices.slice(0, 2).map(n => esc(n.title) + ' <small>' + esc([n.target, dueText(n)].filter(Boolean).join(' · ')) + '</small>').join('<br>') : '연결된 공고 없음'}</dd>` : ''}
      ${a || g.ai && !canRead(x.k) ? `<dt>AI 요약</dt><dd>${!a ? '연구 주제와 연결된 자료가 없어 요약하지 못했어요.' : a.failed ? '요약을 만들지 못했어요. 상세 보기에서 다시 질문할 수 있어요.' : a.found ? (x.linked ? '' : '<small>연결된 논문·특허·과제가 없어 연구 주제만 보고 요약했어요.</small><br>') + esc(a.answer) + `<ul class="lca-ev">${a.evidence.map(e => `<li>${esc(e.label)}: ${esc(e.text)}</li>`).join('')}</ul>` : '공개 자료에서 관련 연구를 확인하지 못했어요.'}</dd>` : ''}</dl>
      <button type="button" class="btn" data-lca="open" data-k="${x.k}">상세 보기</button></article>`;
    }).join('');
    document.getElementById('lcaOut').innerHTML = steps(r.log) + (r.message ? `<p class="lca-msg">${esc(r.message)}</p>` : '') + (r.status === 'need_approval' ? '<div class="lca-act"><button type="button" class="btn primary" data-lca="wide">전국에서 다시 찾기</button></div>' : '') + (r.status === 'ask' ? `<div class="lca-act">${r.options.map((o, i) => `<button type="button" class="btn" data-lca="pick" data-i="${i}">${esc(o)}</button>`).join('')}</div>` : '')
      + (r.picks.length ? `<h3>${esc([g.region || '전국', g.terms.join(' '), g.degree && DEGREE[g.degree]].filter(Boolean).join(' · '))} 후보 ${r.picks.length}곳</h3>${r.broad ? '<p class="muted">조건에 모두 맞는 곳이 없어 일부 단어만 맞는 곳도 포함했어요.</p>' : ''}${items}
      <div class="lca-act"><button type="button" class="btn primary" data-lca="saved">고른 연구실을 내 연구실함에 담기</button><button type="button" class="btn" data-lca="compare">비교함에 담기</button><button type="button" class="btn" data-lca="save">결과 저장</button></div><p id="lcaAdd" class="lca-msg" role="status" hidden></p>` : '')
      + (g ? `<ul class="lca-limits">${[...r.notes, ...LIMITS].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  }
  async function go2(extra) {
    if (ctl) return; const mine = ctl = new AbortController(); drawForm(true); document.getElementById('lcaOut').innerHTML = '';
    try { last = await run({ ...form, ...extra }, { signal: mine.signal, onStep: s => { document.getElementById('lcaOut').innerHTML = steps(s.log, s.thinking); } }); draw(last); }
    catch (e) { console.error(e); document.getElementById('lcaOut').innerHTML = '<p class="lca-msg">Agent를 실행하지 못했어요. 잠시 후 다시 시도해 주세요.</p>'; }
    finally { ctl = null; drawForm(false); }
  }
  // 되물은 질문에 이용자가 답하면 그 조건으로 다시 실행
  function pick(o) {
    if (ctl || !o) return;
    if (last.kind === 'region') { form.region = o; go2({ regionOk: true }); return; }
    form.degree ||= understand(form).goal?.degree || ''; // 앞 문장에 있던 과정과 지역은 이어서 씀
    form.topic = [...areasIn(form.topic), o].join(' '); go2({ asked: true });
  }
  // 이미 담은 곳인지 표시
  const inBox = k => [['saved', '연구실함'], ['compare', '비교함']].filter(([w]) => state[w].includes(mainLab(k))).map(([, l]) => `<span class="lca-by">${l}에 담김</span>`).join('');
  // 담기만 하고 빼지 않음. 여러 번 눌러도 이미 담긴 곳은 그대로 둠. 안내는 Agent 창에 가려지지 않게 창 안에 보여 줌
  function addTo(what) {
    const label = what === 'compare' ? '비교함' : '내 연구실함', say = t => { const el = document.getElementById('lcaAdd'); el.hidden = false; el.textContent = t; };
    const picked = [...new Set([...document.querySelectorAll('#lcaOut input:checked')].map(e => mainLab(e.value)))], fresh = picked.filter(k => !state[what].includes(k)), had = picked.length - fresh.length;
    if (!picked.length) return say('담을 연구실을 먼저 골라 주세요. 연구실 이름 왼쪽 칸을 누르면 골라져요.');
    if (!fresh.length) return say(`고른 ${picked.length}곳은 이미 ${label}에 있어요. 그대로 두었어요.`);
    const room = 3 - state.compare.length;
    if (what === 'compare' && fresh.length > room) return say(room > 0 ? `비교함은 3곳까지예요. 지금 ${state.compare.length}곳이 있어 ${room}곳만 더 담을 수 있어요. 고른 곳을 줄이거나 내 연구실함에 담아 주세요.` : '비교함이 3곳으로 가득 찼어요. 비교·컨택 화면에서 빼고 담거나 내 연구실함에 담아 주세요.');
    fresh.forEach(what === 'compare' ? k => window.toggleCompare(k) : k => window.toggleSave(k));
    let kept = false; try { kept = localStorage.getItem('lc2_' + what) === JSON.stringify(state[what]); } catch { /* 저장 공간을 못 쓰는 브라우저 */ }
    document.querySelectorAll('#lcaOut [data-in]').forEach(e => { e.innerHTML = inBox(e.dataset.in); });
    say(`${label}에 ${fresh.length}곳을 담았어요.${had ? ` ${had}곳은 이미 있어 그대로 두었어요.` : ''} 지금 ${state[what].length}곳이 있어요.${kept ? '' : ' 다만 이 브라우저에 저장하지 못해, 창을 닫으면 사라질 수 있어요.'}`);
  }
  function report(r) {
    const g = r.goal;
    return ['# 연구실 탐색 결과', '', '- 주제: ' + g.terms.join(' '), '- 지역: ' + (g.region || '전국'), '- 희망 과정: ' + DEGREE[g.degree], '- 실행: ' + new Date(r.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) + ', 도구 ' + r.calls + '회(AI 판단 ' + r.plans + '회), ' + (r.ms / 1000).toFixed(1) + '초', r.message ? '- 안내: ' + r.message : null, '',
      ...r.picks.flatMap((x, i) => { const p = profile(x.k), a = r.sum[x.k]; return [`## ${i + 1}. ${name(x.k)}`, '- 소속: ' + [p.school, p.department].filter(Boolean).join(' '), '- 찾은 이유: ' + x.why.join(', '), p.topic ? '- 연구 주제: ' + p.topic : null, '- 공개 자료: ' + recText(x, r), ...(r.checkedNotices ? ['- 모집 공고: ' + (x.notices.map(n => n.title + ' (' + dueText(n) + ')').join('; ') || '연결된 공고 없음')] : []), ...(a?.found ? ['- AI 요약: ' + a.answer, ...a.evidence.map(e => '  - 근거: ' + e.label + ' · ' + e.text)] : []), p.url ? '- 출처: ' + p.url : null, '']; }),
      '## 확인할 점', ...[...r.notes, ...LIMITS].map(x => '- ' + x)].filter(x => x !== null).join('\n');
  }
  const download = () => last?.goal && window.LCSAVE?.(new Blob([report(last)], { type: 'text/markdown;charset=utf-8' }), 'lab-agent-' + today() + '.md');
  function open(topic) { const d = box(); if (topic) form.topic = topic; if (!ctl) drawForm(false); if (!d.open) d.showModal(); document.getElementById('lcaTopic')?.focus(); }

  document.head.insertAdjacentHTML('beforeend', '<style>' + css + '</style>');
  const home = window.renderHome;
  if (typeof home === 'function') window.renderHome = function () { const r = home.apply(this, arguments); document.querySelector('.searchMain .discover')?.insertAdjacentHTML('afterend', `<button type="button" class="lca-open" onclick="LCAgent.open()">${ico('search', 17)}조건에 맞는 연구실 찾아 주는 Agent</button>`); return r; };
  window.LCAgent = { open, run, understand, report, TOOLS, LIMIT };
})();
