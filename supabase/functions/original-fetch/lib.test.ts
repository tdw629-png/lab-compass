// 실행: node --test --experimental-strip-types supabase/functions/original-fetch/lib.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { near, norm, okLicense, sameTitle } from "./lib.ts";
test("두 폴더의 공용 코드가 같음", () => assert.equal(readFileSync(new URL("./lib.ts", import.meta.url), "utf8"), readFileSync(new URL("../collect-pmc/lib.ts", import.meta.url), "utf8")));
test("제목 비교", () => {
  assert.ok(sameTitle("Development of a <i>starch</i>/gum-based edible coating", "Development of a starch/gum–based edible coating"));
  assert.ok(sameTitle("채소농가의 위험회피실태 분석 연구", "채소농가의 위험회피 실태분석 연구"));
  assert.ok(!sameTitle("Introduction", "Introduction"));
  assert.ok(!sameTitle("서평", "서평"));
  assert.ok(!sameTitle("A study on the effect of green tea extract on mice", "A study on the effect of green tea extract on rats"));
  const long = "Influence of co-ligand on the biological properties of Schiff base metal complexes in vitro";
  assert.ok(sameTitle(long, long + ": Synthesis and characterization"));
  assert.ok(!sameTitle("Synthesis of metal complexes part one", "Synthesis of metal complexes part one: extra"));
});
test("연도와 이용 허락", () => {
  assert.ok(near(2020, 2021) && !near(2020, 2022) && !near(null, 2020) && !near(undefined, undefined));
  for (const l of ["CC BY", "CC BY-NC-ND", "CC0", "Public Domain"]) assert.ok(okLicense(l), l);
  for (const l of ["TDM", "NO-CC CODE", "", null, "ACCC"]) assert.ok(!okLicense(l), String(l));
  assert.equal(norm("Ａβ-１ 가"), "aβ1가");
});
