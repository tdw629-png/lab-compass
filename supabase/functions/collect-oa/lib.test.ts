// 실행: node --test --experimental-strip-types supabase/functions/collect-oa/lib.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, safeUrl, trust } from "./lib.ts";
const p = (status: any, license: any, url: any = "https://a.org/x.pdf", isOpenAccess = true) => classify({ isOpenAccess, openAccessPdf: { url, status, license } });
test("공개가 아니거나 없는 논문", () => { for (const x of [null, undefined, {}, { isOpenAccess: false, openAccessPdf: { url: "https://a.org", status: "GOLD" } }]) assert.equal(classify(x).f, "0"); });
test("이용 허락이 분명해야 사이트 안에서 연다", () => {
  assert.equal(p("GOLD", null).f, "?"); assert.equal(p("HYBRID", "CCBYNC").f, "?");
  assert.equal(p("BRONZE", null).f, "2"); assert.equal(p("HYBRID", null).f, "2");
  assert.equal(p("GREEN", null).f, "0"); assert.deepEqual([p("GREEN", "CCBY").f, p("GREEN", "CCBY").alt], ["?", "0"]);
});
test("쓸 수 없는 주소는 출판사 연결로", () => {
  for (const u of ["https://doi.org/10.1/x", "http://127.0.0.1/x", "https://localhost/x", "ftp://a.org/x", "https://a.org:8080/x", "", null, "https://u:p@a.org/"]) assert.equal(safeUrl(u), null);
  assert.equal(p("GOLD", "CCBY", "https://doi.org/10.1/x").f, "2");
  assert.equal(safeUrl("https://pmc.ncbi.nlm.nih.gov/articles/PMC110911/pdf/jv010371.pdf"), "https://europepmc.org/articles/PMC110911?pdf=render");
});
test("주소 신뢰 판단", () => { assert.deepEqual([undefined, { ok: 2, bad: 0 }, { ok: 3, bad: 0 }, { ok: 3, bad: 1 }, { ok: 0, bad: 3 }, { ok: 2, bad: 2 }, { ok: 6, bad: 6 }].map((h) => trust(h)), ["unknown", "unknown", "yes", "yes", "no", "unknown", "no"]); });
