// node --test --experimental-strip-types supabase/functions/rag-search/lib.test.ts   (네트워크·키·DB 없이 실행)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Chunk, DIM, gemini, localStore, MODEL, RagError, search, splitText, toChunks } from "./lib.ts";

const root = new URL("../../../", import.meta.url), knowledge = JSON.parse(readFileSync(new URL("rag/knowledge.json", root), "utf8"));
// 글자 두 개씩을 차원에 흩어 담는 가짜 임베딩. 실제 의미 검색 품질을 재는 용도가 아님
const fake = async (texts: string[]) => texts.map((t) => {
  const v = Array(DIM).fill(0), s = t.replace(/^task: search result \| query: /, "").replace(/[^\p{L}\p{N}]/gu, "");
  for (let i = 0; i < s.length - 1; i++) v[(s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) % DIM]++;
  return v;
});
const build = async (chunks: Chunk[]) => { const v = await fake(chunks.map((c) => c.embedding_text)); return localStore({ model: MODEL, dim: DIM, rows: chunks.map((c, i) => ({ ...c, embedding: v[i] })) }); };
const code = (c: string) => (e: unknown) => e instanceof RagError && e.code === c;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const vec = (n = DIM) => ({ values: Array(n).fill(0.1) });

test("긴 글은 한도 안에서 나누고 내용을 잃지 않음", () => {
  const text = ["가".repeat(300), "나".repeat(300), "다. ".repeat(200), "라".repeat(900)].join("\n\n"), parts = splitText(text, 400);
  assert.ok(parts.length > 3 && parts.every((p) => p.length <= 400));
  assert.equal(parts.join("").replace(/\s/g, ""), text.replace(/\s/g, ""));
});
test("knowledge.json을 청크로 바꿈", () => {
  const list = toChunks(knowledge);
  assert.equal(list.length, knowledge.chunks.length);
  assert.ok(list.every((c) => c.embedding_text.startsWith("title: ") && c.content));
});
test("형식이 잘못된 지식베이스는 거절", () => {
  assert.throws(() => toChunks({}), code("bad_knowledge"));
  assert.throws(() => toChunks({ chunks: [{ ...knowledge.chunks[0], access: "모두" }] }), code("bad_knowledge"));
  assert.throws(() => toChunks({ chunks: [knowledge.chunks[0], knowledge.chunks[0]] }), code("bad_knowledge"));
});
test("모델·차원이 요청마다 같고 키는 헤더에만 있음", async () => {
  let seen: any;
  await gemini("test-key", { fetch: (async (u: string, o: any) => { seen = { u, o }; return reply({ embeddings: [vec(), vec()] }); }) as any })(["a", "b"]);
  const body = JSON.parse(seen.o.body);
  assert.ok(body.requests.every((r: any) => r.model === `models/${MODEL}` && r.outputDimensionality === DIM));
  assert.equal(seen.o.headers["x-goog-api-key"], "test-key");
  assert.ok(!seen.u.includes("test-key") && !seen.o.body.includes("test-key"));
});
test("많은 글은 묶음으로 나눠 순서대로 임베딩", async () => {
  const sizes: number[] = [];
  const out = await gemini("k", { fetch: (async (_: string, o: any) => { const n = JSON.parse(o.body).requests.length; sizes.push(n); return reply({ embeddings: Array.from({ length: n }, () => vec()) }); }) as any })(Array(120).fill("x"));
  assert.deepEqual(sizes, [50, 50, 20]); assert.equal(out.length, 120);
});
test("키가 없거나 차원이 다르면 예외", async () => {
  await assert.rejects(gemini(undefined)(["a"]), code("not_configured"));
  await assert.rejects(gemini("k", { fetch: (async () => reply({ embeddings: [vec(256)] })) as any })(["a"]), code("model_mismatch"));
  assert.throws(() => localStore({ model: "다른-모델", dim: DIM, rows: [] }), code("model_mismatch"));
});
test("429는 다시 시도하고 400은 바로 실패", async () => {
  let n = 0; const wait = async () => {};
  assert.equal((await gemini("k", { wait, fetch: (async () => ++n < 3 ? reply({}, 429) : reply({ embeddings: [vec()] })) as any })(["a"])).length, 1);
  n = 0; await assert.rejects(gemini("k", { wait, fetch: (async () => (n++, reply({}, 400))) as any })(["a"]), code("embedding_failed")); assert.equal(n, 1);
  n = 0; await assert.rejects(gemini("k", { wait, fetch: (async () => { n++; throw new TypeError("offline"); }) as any })(["a"]), code("embedding_failed")); assert.equal(n, 3);
});
test("서로 다른 문서 3개를 점수순으로, ID·출처·점수와 함께 반환", async () => {
  const out = await search("연구실은 몇 곳까지 비교할 수 있나요?", { embed: fake, store: await build(toChunks(knowledge)), min: 0.05 });
  assert.equal(out.length, 3); assert.equal(new Set(out.map((r) => r.doc_id)).size, 3);
  assert.ok(out[0].score >= out[1].score && out[1].score >= out[2].score);
  assert.equal(out[0].doc_id, "LC-FAQ-001"); assert.ok(out[0].sources.includes("web-gpt/reader.js")); assert.equal(typeof out[0].score, "number");
});
test("관리자 문서는 권한이 있을 때만 나옴", async () => {
  const store = await build(toChunks(knowledge)), q = "DB 용량이 기준을 넘었을 때 vacuum full";
  assert.ok((await search(q, { embed: fake, store, min: 0 })).every((r) => r.doc_id !== "LC-OPS-001"));
  assert.equal((await search(q, { embed: fake, store, min: 0, access: ["public", "admin"] }))[0].doc_id, "LC-OPS-001");
});
test("결과 없음, 빈 색인, 잘못된 질문은 서로 다른 예외", async () => {
  const store = await build(toChunks(knowledge));
  await assert.rejects(search("질문", { embed: fake, store, min: 1.1 }), code("no_results"));
  await assert.rejects(search("질문", { embed: fake, store: await build([]) }), code("index_empty"));
  let called = 0; const spy = async (t: string[]) => { called++; return fake(t); };
  for (const q of ["", "   ", "!!!", null]) await assert.rejects(search(q, { embed: spy, store }), code("empty_question"));
  await assert.rejects(search("가".repeat(301), { embed: spy, store }), code("question_too_long")); assert.equal(called, 0);
});
test("DB의 벡터 차원이 코드와 같음", () => {
  const sql = readFileSync(new URL("supabase/migrations/20261231005632_rag_search.sql", root), "utf8"), dims = [...sql.matchAll(/vector\((\d+)\)/g)].map((m) => +m[1]);
  assert.ok(dims.length >= 3 && dims.every((d) => d === DIM));
});
