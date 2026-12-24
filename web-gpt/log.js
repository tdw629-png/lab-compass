/* 랩나침반 공통 로그 수집. sendLog(이벤트명, { level, duration, code, source })
   - 검색어, 질문, 메모, 메일, 파일 이름, 오류 메시지, 주소의 # 뒤 내용은 읽어서 보내지 않습니다. 정해진 짧은 코드만 보냅니다.
   - 어떤 경우에도 예외를 던지지 않고 화면 동작을 기다리게 하지 않습니다.
   - reader.js보다 먼저 불러야 합니다. 기존 함수는 바꾸지 않고 DOMContentLoaded 때 앞뒤로 기록만 덧붙입니다. */
(() => {
  'use strict';
  const HOSTS = ['labcompass-kr.github.io'];
  const PAGES = new Set(['home', 'labs', 'people', 'career', 'lab_all', 'schools', 'ust', 'school_all', 'papers', 'patents', 'projects', 'work_all',
    'notices', 'admit', 'seasons', 'recruit_all', 'stats', 'all', 'saved', 'compare', 'study']);
  const CLASSES = new Set(['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'DOMException',
    'QuotaExceededError', 'NetworkError', 'SecurityError', 'NotAllowedError', 'InvalidStateError', 'DataCloneError']);
  const BATCH = 20, WAIT = 5000, MAX_QUEUE = 60, MAX_SESSION = 300, SAME_ERROR = 30000;
  // 자동 시험 브라우저(navigator.webdriver)의 기록은 운영 로그에 섞이지 않게 보내지 않음
  const enabled = HOSTS.includes(location.hostname) && !window.claude?.use && !navigator.webdriver;
  let queue = [], timer = 0, sending = false, stopped = !enabled, pauseUntil = 0, fails = 0, total = 0;
  const lastError = new Map(), known = new WeakSet();
  const safe = fn => { try { return fn(); } catch { /* 로그 때문에 화면이 멈추지 않게 함 */ } };

  const page = () => {
    const p = location.hash.slice(1).split('?')[0]; // 화면 이름만. ? 뒤의 검색어는 쓰지 않음
    return PAGES.has(p) ? p : 'home';
  };

  function sendLog(event, opt) {
    safe(() => {
      if (stopped || total >= MAX_SESSION || queue.length >= MAX_QUEUE) return;
      const o = opt || {}, level = o.level || 'info';
      if (level !== 'info') { // 같은 오류가 이어지면 30초에 한 번만
        const k = event + '|' + o.code + '|' + o.source, now = Date.now();
        if (now - (lastError.get(k) || 0) < SAME_ERROR) return;
        lastError.set(k, now);
      }
      const row = { event: String(event), level, page: page(), occurred_at: new Date().toISOString() };
      if (Number.isFinite(o.duration)) row.duration_ms = Math.min(600000, Math.max(0, Math.round(o.duration)));
      if (o.code) row.code = String(o.code);
      if (o.source) row.source = String(o.source);
      total++; queue.push(row);
      if (queue.length >= BATCH) flush(); else plan(WAIT);
    });
  }
  function plan(ms) { if (!timer && !stopped) timer = setTimeout(() => { timer = 0; flush(); }, Math.max(ms, pauseUntil - Date.now())); }

  async function flush() {
    if (sending || stopped || !queue.length) return;
    if (Date.now() < pauseUntil) { plan(WAIT); return; }
    const c = window.LC_SUPABASE;
    if (!c?.url || !c?.key) { stopped = true; queue = []; return; }
    const rows = queue.splice(0, BATCH), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    sending = true;
    let retry = false;
    try {
      const r = await fetch(c.url + '/functions/v1/service-log', { method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal,
        headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ events: rows }) });
      if ([401, 403, 404].includes(r.status)) { stopped = true; queue = []; }           // 설정 문제: 이 화면에서는 그만 보냄
      else if (r.status === 429) pauseUntil = Date.now() + 300000;                         // 한도 초과: 5분 쉼
      else if (r.status >= 500) retry = true;
      else fails = 0;
    } catch { retry = true; }
    clearTimeout(t); sending = false;
    if (retry) {
      if (++fails >= 5) { stopped = true; queue = []; return; }
      queue = rows.concat(queue).slice(0, MAX_QUEUE);
      pauseUntil = Date.now() + Math.min(300000, 10000 * 2 ** (fails - 1));
    }
    if (queue.length) plan(queue.length >= BATCH ? 0 : WAIT);
  }
  window.sendLog = sendLog;
  if (!enabled) return;

  addEventListener('pagehide', () => safe(flush));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') safe(flush); });

  /* ---- 프로그램 오류: 종류와 파일·줄 번호만 보냄. 메시지는 입력 내용이 섞일 수 있어 보내지 않음 ---- */
  const FILE = /(index\.html|log\.js|lcmcp\.js|reader\.js|supabase-config\.js)(?:\?v=[0-9a-f]+)?(?::(\d{1,6}))?/;
  const where = text => { const m = FILE.exec(String(text || '')); return m ? m[1] + (m[2] ? ':' + m[2] : '') : ''; };
  function appError(e, source) {
    if (e && typeof e === 'object') { if (known.has(e)) return; known.add(e); }
    if (e?.name === 'AbortError') return;
    const src = source || where(e?.stack);
    if (src) sendLog('app_error', { level: 'error', code: CLASSES.has(e?.name) ? e.name : 'other', source: src });
  }
  addEventListener('error', ev => safe(() => {
    const el = ev.target;
    if (el instanceof HTMLScriptElement) { const s = where(el.src); if (s && el.src.startsWith(location.origin)) sendLog('app_error', { level: 'error', code: 'script_load', source: s }); return; }
    if (!(ev instanceof ErrorEvent)) return;
    const f = ev.filename || '';
    if (!f.startsWith(location.origin)) return; // 확장 프로그램이나 다른 사이트의 오류는 제외
    appError(ev.error, where(f + ':' + ev.lineno) || 'index.html:' + ev.lineno);
  }), true);
  addEventListener('unhandledrejection', ev => safe(() => appError(ev.reason)));

  /* ---- 기존 함수의 앞뒤에 기록을 덧붙임. 인자·반환값·예외는 그대로 둠 ---- */
  function wrap(obj, name, before, after, fail) {
    const orig = obj?.[name];
    if (typeof orig !== 'function') return;
    obj[name] = function (...a) {
      const t0 = performance.now(), ctx = before && safe(() => before(a));
      const bad = e => safe(() => fail ? fail(e, performance.now() - t0) : appError(e));
      let r;
      try { r = orig.apply(this, a); } catch (e) { bad(e); throw e; }
      const good = v => after && safe(() => after(ctx, performance.now() - t0, v));
      if (typeof r?.then === 'function') r.then(good, bad); else good(r);
      return r;
    };
  }
  const run = code => (go, duration) => { if (go) sendLog('feature_run', { code, duration }); };
  const yes = () => true;

  function install() {
    // 화면 접속: 검색어나 필터만 바뀐 경우는 빼고, 화면이 바뀔 때만
    let shown = null;
    wrap(window, 'readRoute', null, () => {
      if (shown === null) sendLog('app_ready', { duration: performance.now() });
      if (state.route !== shown) { shown = state.route; sendLog('page_view'); }
    });
    wrap(window, 'openRow', null, () => sendLog('detail_open'));
    wrap(window, 'runSearch', a => ({ id: a[0], last }), (c, duration) => {
      if (c.id === uid && !jobBusy && last !== c.last) sendLog('search_run', { code: active.q ? 'query' : 'browse', duration });
    });
    wrap(window, 'failure', a => appError(a[0], where(a[0]?.stack) || 'search'));
    wrap(window, 'bytes', null, null, (e, duration) => { known.add(e); sendLog('api_error', { level: 'error', code: 'network', source: 'data_file', duration }); });

    // 기록 저장: 실제로 브라우저에 저장됐는지 다시 읽어 확인
    let saves = 0, saved = true, notes = JSON.stringify(state.notes), noteTimer = 0;
    const record = code => sendLog(saved ? 'record_save' : 'record_save_failed', { code, level: saved ? 'info' : 'error' });
    wrap(window, 'savePrefs', null, () => {
      saves++; saved = false;
      safe(() => { saved = ['saved', 'compare', 'notes'].every(k => localStorage.getItem('lc2_' + k) === JSON.stringify(state[k])); });
      const now = JSON.stringify(state.notes);
      if (now !== notes) { notes = now; clearTimeout(noteTimer); noteTimer = setTimeout(() => record('note'), 3000); } // 입력이 멈추면 한 번만
    });
    for (const [fn, what] of [['toggleSave', 'saved'], ['toggleCompare', 'compare']])
      wrap(window, fn, () => state[what].length, n => { const d = state[what].length - n; if (d) record(what + (d > 0 ? '_add' : '_remove')); });
    wrap(window, 'lcBackupSave', yes, (_, __, v) => { sendLog(v === false ? 'record_save_failed' : 'record_save', { code: 'backup_export', level: v === false ? 'error' : 'info' }); });
    wrap(window, 'lcBackupLoad', () => saves, n => { if (saves > n) { clearTimeout(noteTimer); record('backup_import'); } });
    const talk = () => { try { return localStorage.getItem('lc_talk_v1'); } catch { return null; } };
    if (typeof TalkStore !== 'undefined') wrap(TalkStore, 'set', a => ({ any: a[1]?.length > 0, old: talk() }), c => {
      if (!c.any) return;
      const ok = talk() !== c.old; sendLog(ok ? 'record_save' : 'record_save_failed', { code: 'ai_talk', level: ok ? 'info' : 'error' });
    });

    // 화면이 안내문으로 바꿔 보여 주는 AI 처리 중의 코드 오류 (서버 응답 문제는 api_error로 따로 기록)
    for (const n of ['ask', 'askLab']) wrap(window.LCAI, n, null, null, e => { if (e?.name !== 'Error') appError(e); });

    // 주요 기능 실행
    wrap(window, 'askNow', a => { const k = stack.at(-1)?.k; return k && !activeAsk && String(a[0] || '').trim() ? { code: askModeOf(k) === 'find' ? 'evidence_search' : 'ai_question' } : null; },
      (c, duration) => { if (c) sendLog('feature_run', { code: c.code, duration }); });
    wrap(window, 'orgGenerate', yes, run('mail_draft'));
    wrap(window, 'orgCopy', () => !!document.getElementById('org-draft')?.value.trim(), run('mail_copy'));
    wrap(window, 'savePDF', () => !(stack.length && isPaper(stack.at(-1).k)), run('pdf_save')); // 논문은 Desk.download에서 기록
    if (typeof Desk !== 'undefined') {
      wrap(Desk, 'download', yes, run('pdf_save'));
      wrap(Desk, 'translate', yes, run('translate'));
      wrap(Desk, 'ask', () => !!document.getElementById('nbQuestion')?.value.trim(), run('notebook_ask'));
    }
    if (typeof Patents !== 'undefined') wrap(Patents, 'open', yes, run('patent_open'));
    if (typeof OriginalFiles !== 'undefined') wrap(OriginalFiles, 'open', yes, run('original_open'));
  }
  // reader.js의 initApp보다 먼저 등록되므로, 첫 화면을 그리기 전에 준비가 끝남
  document.addEventListener('DOMContentLoaded', () => safe(install));
})();
