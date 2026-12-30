/* 운영 모니터링 판정 규칙. 상태값(monitor_snapshot)을 받아 정상·경고·위험과 원인, 개선 방법을 돌려줌
   화면(monitor.js)과 시험(monitor-rules.test.mjs)이 함께 씀. 화면이나 서버에 접근하지 않는 순수 계산 */
(root => {
  const RANK = { ok: 0, unknown: 1, warn: 2, bad: 3 }, LABEL = { ok: '정상', warn: '경고', bad: '위험', unknown: '확인 불가' };
  const worst = list => list.reduce((a, b) => RANK[b] > RANK[a] ? b : a, 'ok');
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(+v) ? +v : null;
  const LIMIT = {
    db: { warn: 430, bad: 440, max: 500 },              // MB. 440에서 공개 원문 확인이 멈추고, 500이 무료 한도
    jobs: { crossref: [90, 240], oa: [30, 120], pmc: [30, 120], new: [26 * 60, 50 * 60] }, // 마지막 정상 종료 뒤 지난 시간(분): 경고, 위험
    fail: { warn: 10, bad: 30, min: 2 },                // 24시간 실패율(%). 실패가 2번 이상일 때만
    error: { warn: 3, bad: 10, min: 2, badMin: 3 }      // 24시간 방문자 기록 중 오류 비율(%). 한 번뿐인 오류로는 경고하지 않음
  };
  const JOB = { crossref: '인용 수 갱신', oa: '공개 원문 확인', pmc: 'PMC 원문 확인', new: '새 논문 추가' };
  const span = m => m < 60 ? Math.round(m) + '분' : m < 2880 ? +(m / 60).toFixed(1) + '시간' : +(m / 1440).toFixed(1) + '일';
  const unknown = (id, name, basis) => ({ id, name, status: 'unknown', value: '값 없음', basis, detail: [], cause: ['상태값을 받지 못했어요.'], fix: ['새로고침해 보고, 계속되면 Supabase에서 monitor_snapshot 함수와 표가 있는지 확인하세요.'] });

  function db(d) {
    const L = LIMIT.db, basis = { ok: `${L.warn}MB 미만`, warn: `${L.warn}MB 이상`, bad: `${L.bad}MB 이상` }, name = 'DB 용량', mb = num(d?.mb);
    if (mb === null || mb <= 0) return unknown('db', name, basis);
    const status = mb >= L.bad ? 'bad' : mb >= L.warn ? 'warn' : 'ok', cache = num(d.cache_mb) ?? 0, live = num(d.cache_live_mb) ?? cache, top = Array.isArray(d.top) ? d.top : [], cause = [], fix = [];
    if (status !== 'ok') {
      cause.push(status === 'bad' ? `${L.bad}MB를 넘어 공개 원문 확인 작업이 멈춰요. 무료 한도 ${L.max}MB까지 ${Math.max(0, L.max - mb).toFixed(0)}MB 남았어요.` : `원문 확인이 멈추는 ${L.bad}MB까지 ${(L.bad - mb).toFixed(0)}MB 남았어요.`);
      if (cache >= 30) { cause.push(`방문자가 연 원문의 임시 사본이 ${cache.toFixed(0)}MB를 차지해요.`); fix.push('임시 원문 보관 상한(original_cache_trim, 현재 25MB)을 확인하고 필요하면 더 낮추세요. 임시 사본은 다시 받을 수 있어요.'); }
      if (cache - live >= 15) { cause.push(`그중 ${(cache - live).toFixed(0)}MB는 이미 지운 자료가 차지한 빈자리예요.`); fix.push('Supabase SQL Editor에서 vacuum full public.original_cache; 를 실행해 빈자리를 돌려받으세요(매일 새벽 4시 10분에도 자동으로 해요). 실행하는 몇 초 동안 원문 열기가 멈춰요.'); }
      const big = top.filter(t => t.name !== 'original_cache').slice(0, 2); if (big.length) cause.push('큰 표: ' + big.map(t => `${t.name} ${num(t.mb)}MB`).join(', '));
      fix.push('줄일 자료가 없으면 Supabase 유료 요금제로 용량을 늘리세요.');
    }
    return { id: 'db', name, status, value: `${mb.toFixed(0)}MB`, note: `무료 한도 ${L.max}MB의 ${(mb / L.max * 100).toFixed(0)}%`, meter: Math.min(100, mb / L.max * 100), basis, detail: top.map(t => [t.name, `${num(t.mb)}MB`]), cause, fix };
  }

  function whyJob(e, full) {
    e = String(e || '');
    if (full) return ['DB 용량이 기준을 넘어 스스로 쉬는 중이에요.', '먼저 DB 용량을 줄이세요. 줄면 다음 실행부터 자동으로 다시 돌아요.'];
    if (/429|한도|붐비/.test(e)) return ['외부 서비스의 호출 한도에 걸렸어요.', '다음 실행에서 자동으로 이어져요. 하루 넘게 계속되면 실행 간격을 늘리세요.'];
    if (/statement timeout|canceling statement/i.test(e)) return ['DB 조회가 제한 시간을 넘었어요.', '한 번에 처리하는 건수를 줄이고, Supabase의 Query Performance에서 느린 조회를 확인하세요.'];
    if (/HTTP 5\d\d|시간 초과|연결 실패|timed? ?out/i.test(e)) return ['외부 서비스가 응답하지 않았어요.', '잠시 뒤 자동으로 다시 시도해요. 계속되면 해당 서비스의 상태 페이지를 확인하세요.'];
    return e ? [`마지막 오류: ${e}`, 'Supabase의 Edge Functions 로그에서 자세한 내용을 확인하세요.'] : ['실행 기록이 남지 않았어요.', 'Supabase의 Integrations > Cron에서 실행 기록과 함수 배포 상태를 확인하세요.'];
  }
  function jobs(list, at, dbMb) {
    const F = LIMIT.fail, basis = { ok: '경고 기준에 드는 작업이 없음', warn: '정상 종료가 끊긴 지 원문 확인 30분, 인용 수 90분, 새 논문 26시간 이상. 또는 하루 실패율 10% 이상(2번 이상)', bad: '끊긴 지 원문 확인 2시간, 인용 수 4시간, 새 논문 50시간 이상. 또는 하루 실패율 30% 이상(2번 이상)이거나 자동 실행이 꺼짐' }, name = '자동 수집', now = Date.parse(at);
    if (!Array.isArray(list) || !list.length || !Number.isFinite(now)) return unknown('jobs', name, basis);
    const rows = list.filter(j => JOB[j.id]).map(j => {
      const [w, b] = LIMIT.jobs[j.id], runs = num(j.runs) ?? 0, failed = num(j.failed) ?? 0, rate = runs ? failed / runs * 100 : 0, ok = Date.parse(j.last_ok), late = Number.isFinite(ok) ? Math.max(0, (now - ok) / 60000) : Infinity;
      if (j.todo === false) return { ...j, status: 'ok', text: '모두 끝나 쉬는 중' };
      const text = `${Number.isFinite(late) ? span(late) + ' 전 정상 종료' : '최근 8일 안에 정상 종료 없음'} · 24시간 ${runs}회 중 실패 ${failed}회`;
      if (!j.active) return { ...j, status: 'bad', text, cause: '자동 실행이 꺼져 있어요.', fix: 'Supabase의 Integrations > Cron에서 작업을 다시 켜세요.' };
      const delay = late >= b ? 'bad' : late >= w ? 'warn' : 'ok', bad = failed >= F.min ? rate >= F.bad ? 'bad' : rate >= F.warn ? 'warn' : 'ok' : 'ok', status = worst([delay, bad]);
      if (status === 'ok') return { ...j, status, text };
      const full = delay !== 'ok' && (j.id === 'oa' ? dbMb >= 440 : (j.id === 'pmc' || j.id === 'new') && dbMb >= 470), [c, f] = whyJob(j.last_error, full);
      return { ...j, status, text, cause: (delay !== 'ok' ? `${Number.isFinite(late) ? span(late) + '째' : '8일 넘게'} 정상 종료가 없어요(기준 ${span(w)}). ` : `24시간 실패율이 ${rate.toFixed(0)}%예요. `) + c, fix: f };
    });
    const status = worst(rows.map(r => r.status)), out = rows.filter(r => r.status !== 'ok');
    return { id: 'jobs', name, status, value: `${rows.length - out.length}/${rows.length} 정상`, note: '정상으로 돌고 있는 작업 수', basis, detail: rows.map(r => [JOB[r.id], r.text, r.status]), cause: out.map(r => `${JOB[r.id]}: ${r.cause}`), fix: [...new Set(out.map(r => r.fix))] };
  }

  const WHY = [
    [e => e.event === 'api_error' && e.code === 'timeout', 'DB 응답이 10초를 넘었어요', '수집 작업과 접속이 겹치는 시간인지 확인하고, Supabase의 Query Performance에서 lc_api의 느린 조회를 찾아 줄이세요.'],
    [e => e.event === 'api_error' && /^http_5/.test(e.code || ''), 'DB나 서버 함수가 오류로 답했어요', 'Supabase의 Logs에서 같은 시각의 Postgres와 Edge Functions 오류를 확인하세요.'],
    [e => e.event === 'api_error' && e.code === 'http_429', '짧은 시간에 요청이 몰렸어요', '접속이 갑자기 늘었는지 확인하고, 필요하면 호출 제한을 조정하세요.'],
    [e => e.event === 'api_error', '자료를 받지 못했어요', 'GitHub Pages와 Supabase의 상태 페이지를 확인하세요.'],
    [e => e.event === 'app_error', '화면 코드에서 오류가 났어요', '표시된 파일과 줄을 확인하세요. 최근 배포 뒤에 시작됐다면 이전 버전으로 되돌리세요.'],
    [e => /save_failed/.test(e.event || ''), '브라우저에 저장하지 못했어요', '방문자 브라우저의 저장 공간이 막혔거나 가득 찬 경우예요. 여러 명에게 나타나면 저장 코드를 확인하세요.']
  ];
  function visits(v) {
    const L = LIMIT.error, basis = { ok: `오류 비율 ${L.warn}% 미만`, warn: `${L.warn}% 이상이고 오류 ${L.min}건 이상`, bad: `${L.bad}% 이상이고 오류 ${L.badMin}건 이상` }, name = '방문자 오류율', total = num(v?.total), errors = num(v?.errors);
    if (total === null || errors === null || errors > total) return unknown('visits', name, basis);
    const by = Array.isArray(v.by) ? v.by : [];
    if (!total) return { id: 'visits', name, status: 'ok', value: '방문 없음', note: '최근 24시간 동안 남은 이용 기록이 없어요', basis, detail: [], cause: [], fix: [] };
    const rate = errors / total * 100, status = rate >= L.bad && errors >= L.badMin ? 'bad' : rate >= L.warn && errors >= L.min ? 'warn' : 'ok', cause = [], fix = [];
    if (status !== 'ok') for (const e of by) { const [, c, f] = WHY.find(([t]) => t(e)) || [0, '알 수 없는 오류예요', 'service_logs에서 자세한 기록을 확인하세요.']; cause.push(`${c}: ${num(e.n)}건 (${[e.source, e.code].filter(Boolean).join(', ') || e.event})`); if (!fix.includes(f)) fix.push(f); }
    if (status !== 'ok' && !cause.length) { cause.push('오류 종류를 확인하지 못했어요.'); fix.push('service_logs에서 자세한 기록을 확인하세요.'); }
    return { id: 'visits', name, status, value: `${rate.toFixed(1)}%`, note: `최근 24시간 기록 ${total}건 중 오류 ${errors}건`, basis, detail: by.map(e => [[e.source, e.code].filter(Boolean).join(' · ') || e.event, `${num(e.n)}건`]), cause, fix };
  }

  function evaluate(s) {
    const items = [db(s?.db), jobs(s?.jobs, s?.at, num(s?.db?.mb) ?? 0), visits(s?.visits)];
    return { at: s?.at || null, status: worst(items.map(i => i.status)), items };
  }
  root.LCMonitorRules = { evaluate, LIMIT, LABEL };
})(globalThis);
