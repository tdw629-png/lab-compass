// 실행: node --test --experimental-strip-types supabase/functions/collect-crossref/lib.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDois, parseWork, readNotices } from "./lib.ts";
const D = "10.1000/abc", want = new Set([D]);
const why = (x: object) => { const r = parseWork({ DOI: D, "is-referenced-by-count": 1, ...x }, want); return r.ok ? "ok" : r.reason; };
test("정상 값과 대문자 DOI", () => {
  const r = parseWork({ DOI: "10.1000/ABC", title: ["A <i>b</i>  c"], "is-referenced-by-count": 0 }, want);
  assert.deepEqual(r, { ok: true, row: { d: D, f: true, c: 0, t: "A b c", k: null, r: false } });
});
test("이상 값 거부", () => {
  for (const v of [undefined, null, "3", -1, 1.5]) assert.equal(why({ "is-referenced-by-count": v }), "인용 수가 0 이상의 정수가 아님");
  assert.equal(why({ "is-referenced-by-count": 2e6 }), "인용 수 과다");
  assert.equal(why({ DOI: "10.1000/other" }), "요청하지 않은 DOI");
  assert.equal(why({ DOI: null }), "DOI 형식 오류");
});
test("철회·정정 구분과 중복 합치기", () => {
  const u = { DOI: "10.1/x", type: "Retraction", updated: { "date-parts": [[2024, 3, 1]] } };
  const r = parseWork({ DOI: D, "is-referenced-by-count": 1, "updated-by": [u, { ...u, source: "retraction-watch" }] }, want);
  assert.ok(r.ok && r.row.r && r.row.k?.length === 1 && r.row.k[0].date === "2024-03-01");
  assert.ok((parseWork({ DOI: D, "is-referenced-by-count": 1, "updated-by": [{ DOI: "10.1/y", type: "correction" }] }, want) as any).row.r === false);
  assert.ok((parseWork({ DOI: D, "is-referenced-by-count": 1, "updated-by": [u, { DOI: "10.1/z", type: "reinstatement" }] }, want) as any).row.r === false);
  assert.deepEqual(readNotices("x"), []);
});
test("DOI 목록 정리", () => assert.deepEqual(cleanDois(["https://doi.org/10.1000/ABC", D, "abc", "10.1000/a,b", 3]), [D]));
