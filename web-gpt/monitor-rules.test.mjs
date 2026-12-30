// node --test web-gpt/monitor-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import './monitor-rules.js';
import './monitor-samples.js';
const { evaluate } = globalThis.LCMonitorRules, S = globalThis.LCMonitorSamples, clone = o => JSON.parse(JSON.stringify(o));
const of = (s, id) => evaluate(s).items.find(i => i.id === id), good = f => { const s = clone(S.good[1]); f?.(s); return s; };
const st = s => evaluate(s).items.map(i => i.status).join();

test('정상: 세 항목 모두 정상이고 원인·개선 방법이 비어 있음', () => { const r = evaluate(good()); assert.equal(r.status, 'ok'); for (const i of r.items) { assert.equal(i.status, 'ok'); assert.deepEqual([i.cause, i.fix], [[], []]); } });
test('DB 용량 경계값', () => { for (const [mb, w] of [[1, 'ok'], [429.9, 'ok'], [430, 'warn'], [439.9, 'warn'], [440, 'bad'], [520, 'bad']]) assert.equal(of(good(s => { s.db.mb = mb; }), 'db').status, w, String(mb)); });
test('DB 용량: 임시 사본과 빈자리를 원인으로 찾음', () => { const i = of(S.db_warn[1], 'db'); assert.equal(i.status, 'warn'); assert.match(i.cause.join(), /임시 사본이 65MB/); assert.match(i.cause.join(), /24MB는 이미 지운/); assert.match(i.fix.join(), /vacuum full/); });
test('DB가 가득 차 멈춘 수집은 그 이유를 말함', () => { const i = of(S.db_bad[1], 'jobs'); assert.equal(i.status, 'bad'); assert.match(i.cause.join(), /DB 용량이 기준을 넘어/); });
test('수집 지연 경계값', () => { for (const [id, k, m, w] of [['crossref', 0, 89, 'ok'], ['crossref', 0, 90, 'warn'], ['crossref', 0, 240, 'bad'], ['oa', 1, 29, 'ok'], ['oa', 1, 30, 'warn'], ['oa', 1, 120, 'bad'], ['new', 3, 1559, 'ok'], ['new', 3, 1560, 'warn'], ['new', 3, 3000, 'bad']]) assert.equal(of(good(s => { s.jobs[k].last_ok = new Date(Date.parse(s.at) - m * 60000).toISOString(); }), 'jobs').status, w, id + m); });
test('수집 실패율: 한 번 실패로는 경고하지 않음', () => { for (const [r, f, w] of [[3, 1, 'ok'], [100, 9, 'ok'], [20, 2, 'warn'], [10, 3, 'bad']]) assert.equal(of(good(s => { s.jobs[1].runs = r; s.jobs[1].failed = f; }), 'jobs').status, w, r + '/' + f); });
test('수집 꺼짐과 조회 시간 초과의 원인', () => { const i = of(S.job_bad[1], 'jobs'); assert.equal(i.status, 'bad'); assert.match(i.cause.join(), /자동 실행이 꺼져/); assert.match(i.cause.join(), /제한 시간을 넘었어요/); assert.equal(i.value, '2/4 정상'); });
test('할 일이 끝난 작업은 멈춰 있어도 정상', () => assert.equal(of(good(s => { s.jobs[2] = { ...s.jobs[2], todo: false, last_ok: null, active: true }; }), 'jobs').status, 'ok'));
test('오류율 경계값', () => { for (const [t, e, w] of [[100, 0, 'ok'], [10, 1, 'ok'], [100, 2, 'ok'], [100, 3, 'warn'], [10, 2, 'warn'], [100, 10, 'bad'], [0, 0, 'ok']]) assert.equal(of(good(s => { s.visits = { total: t, errors: e, by: [] }; }), 'visits').status, w, t + '/' + e); });
test('오류 종류마다 원인과 개선 방법', () => { const i = of(S.error_bad[1], 'visits'); assert.equal(i.status, 'bad'); assert.match(i.cause[0], /화면 코드.*reader\.js:1422/); assert.match(i.cause[1], /http_500/); assert.equal(i.fix.length, 2); });
test('비정상 항목에는 항상 원인과 개선 방법이 있음', () => { for (const [k, [, s]] of Object.entries(S)) for (const i of evaluate(s).items) if (i.status !== 'ok') assert.ok(i.cause.length && i.fix.length, k + i.id); });
test('준비한 상황의 판정', () => assert.deepEqual(Object.fromEntries(Object.entries(S).map(([k, [, s]]) => [k, st(s)])), { good: 'ok,ok,ok', db_warn: 'warn,ok,ok', db_bad: 'bad,bad,ok', job_warn: 'ok,warn,ok', job_bad: 'ok,bad,ok', error_warn: 'ok,ok,warn', error_bad: 'ok,ok,bad', missing: 'unknown,unknown,unknown' }));
test('빠지거나 이상한 값은 정상으로 보지 않음', () => { for (const s of [null, undefined, {}, { at: 'x', db: { mb: 'abc' }, jobs: [], visits: { total: 1, errors: 5 } }]) assert.equal(st(s), 'unknown,unknown,unknown'); });
