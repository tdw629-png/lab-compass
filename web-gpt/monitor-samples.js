/* 모니터링 화면의 "상황 시험"과 자동 시험에 쓰는 가짜 상태값. 실제 서비스 자료가 아님 */
(root => {
  const at = '2026-12-30T08:00:00Z', ago = m => new Date(Date.parse(at) - m * 60000).toISOString();
  const job = (id, min, runs, failed = 0, more = {}) => ({ id, todo: true, active: true, schedule: '', last_ok: min === null ? null : ago(min), runs, failed, last_error: null, ...more });
  const good = () => ({ at,
    db: { mb: 385, cache_mb: 12, cache_live_mb: 11, top: [{ name: 'research_chunks', mb: 150.4 }, { name: 'original_candidates', mb: 53.6 }, { name: 'labs', mb: 47.1 }] },
    jobs: [job('crossref', 17, 48), job('oa', 4, 280, 1), job('pmc', 3, 288), job('new', 480, 1)],
    visits: { total: 96, errors: 1, by: [{ event: 'api_error', code: 'timeout', source: 'lc_api', n: 1, last: ago(400) }] } });
  const make = f => { const s = good(); f(s); return s; };
  root.LCMonitorSamples = {
    good: ['모두 정상', good()],
    db_warn: ['DB 용량 경고', make(s => { s.db = { ...s.db, mb: 434, cache_mb: 65, cache_live_mb: 41 }; })],
    db_bad: ['DB 용량 위험으로 수집 중지', make(s => { s.db = { ...s.db, mb: 462, cache_mb: 90, cache_live_mb: 45 }; s.jobs[1] = job('oa', 190, 210); })],
    job_warn: ['수집 실패 증가', make(s => { s.jobs[1] = job('oa', 6, 40, 6, { last_error: 'Semantic Scholar 공용 한도가 붐빔 (HTTP 429)' }); })],
    job_bad: ['수집 꺼짐·멈춤', make(s => { s.jobs[0] = job('crossref', 300, 40, 0, { active: false }); s.jobs[3] = job('new', 3100, 0, 0, { last_error: 'new_match: canceling statement due to statement timeout' }); })],
    error_warn: ['방문자 오류 증가', make(s => { s.visits = { total: 60, errors: 3, by: [{ event: 'api_error', code: 'timeout', source: 'lc_api', n: 3, last: ago(20) }] }; })],
    error_bad: ['방문자 오류 급증', make(s => { s.visits = { total: 45, errors: 9, by: [{ event: 'app_error', code: 'TypeError', source: 'reader.js:1422', n: 5, last: ago(9) }, { event: 'api_error', code: 'http_500', source: 'lc_api', n: 4, last: ago(12) }] }; })],
    missing: ['상태값을 받지 못함', { at, db: null, jobs: null, visits: null }]
  };
})(globalThis);
