// 지식베이스 임베딩·검색 명령줄 도구 (서버나 내 컴퓨터에서만 실행. 브라우저에서 쓰지 않음)
//   node --experimental-strip-types rag/search/cli.ts index            청크 저장과 임베딩
//   node --experimental-strip-types rag/search/cli.ts search "질문"    상위 3개 문서
//   node --experimental-strip-types rag/search/cli.ts sql              DB에 넣을 SQL 만들기(키 없이)
//   node --experimental-strip-types rag/search/cli.ts eval             실제 모델로 점수를 재고 MIN_SCORE를 정할 때
//   선택: --local(로컬 검색 강제), --admin(관리자 문서 포함), --json
// 환경변수: GEMINI_API_KEY. SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 모두 있으면 pgvector, 없으면 로컬 파일을 씀
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { DIM, gemini, type LocalIndex, localStore, MODEL, RagError, search, type Store, toChunks } from "../../supabase/functions/rag-search/lib.ts";

const at = (p: string) => new URL(p, import.meta.url), LOCAL = at("./index.local.json");
const args = process.argv.slice(2), flag = (f: string) => args.includes(f), [cmd, ...rest] = args.filter((a) => !a.startsWith("--"));
const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: service, GEMINI_API_KEY } = process.env;
const useDb = !!url && !!service && !flag("--local"), embed = gemini(GEMINI_API_KEY);
const chunks = () => toChunks(JSON.parse(readFileSync(at("../knowledge.json"), "utf8")));

async function rpc(name: string, body: unknown): Promise<any> {
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { apikey: service!, ...(service!.startsWith("eyJ") ? { Authorization: `Bearer ${service}` } : {}), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}
const dbStore: Store = {
  match: (v, access, min, top) => rpc("rag_match", { p_embedding: JSON.stringify(v), p_model: MODEL, p_access: access, p_min: min, p_top: top }),
  size: () => rpc("rag_size", { p_model: MODEL }),
};
function readLocal(): LocalIndex {
  if (!existsSync(LOCAL)) throw new RagError("index_empty", "먼저 index를 실행하세요");
  return JSON.parse(readFileSync(LOCAL, "utf8"));
}

async function index() {
  const list = chunks();
  if (useDb) {
    const s = await rpc("rag_load", { p_chunks: list }), todo = await rpc("rag_pending", { p_n: 500 });
    const v = todo.length ? await embed(todo.map((r: any) => r.embedding_text)) : [];
    const n = todo.length ? await rpc("rag_save", { p_model: MODEL, p_rows: todo.map((r: any, i: number) => ({ id: r.id, text_hash: r.text_hash, embedding: JSON.stringify(v[i]) })) }) : 0;
    return console.log(`pgvector: 청크 ${s.total}개, 새로 임베딩 ${n}개 (${MODEL}, ${DIM}차원)`);
  }
  const old = new Map<string, number[]>();
  if (existsSync(LOCAL)) { const o = readLocal(); if (o.model === MODEL && o.dim === DIM) o.rows.forEach((r) => old.set(r.embedding_text, r.embedding)); }
  const todo = list.filter((c) => !old.has(c.embedding_text)), v = todo.length ? await embed(todo.map((c) => c.embedding_text)) : [];
  todo.forEach((c, i) => old.set(c.embedding_text, v[i]));
  writeFileSync(LOCAL, JSON.stringify({ model: MODEL, dim: DIM, rows: list.map((c) => ({ ...c, embedding: old.get(c.embedding_text)! })) }));
  console.log(`로컬: 청크 ${list.length}개, 새로 임베딩 ${todo.length}개 (${MODEL}, ${DIM}차원)`);
}

try {
  if (cmd === "index") await index();
  else if (cmd === "sql") { writeFileSync(at("./load.sql"), `select public.rag_load($rag$${JSON.stringify(chunks())}$rag$::jsonb);\n`); console.log("rag/search/load.sql을 만들었어요. Supabase SQL Editor에서 실행하세요"); }
  else if (cmd === "search") {
    const out = await search(rest.join(" "), { embed, store: useDb ? dbStore : localStore(readLocal()), access: flag("--admin") ? ["public", "admin"] : ["public"] });
    if (flag("--json")) console.log(JSON.stringify(out, null, 2));
    else for (const r of out) console.log(`${r.rank}. [${r.doc_id}] ${r.title} > ${r.section}${r.status === "needs_confirmation" ? " (확인 필요)" : ""}\n   유사도 ${r.score.toFixed(4)} · 출처 ${r.sources.join(", ") || "없음"}\n   ${r.text.replace(/\s+/g, " ").slice(0, 120)}`);
  } else if (cmd === "eval") {
    const store = useDb ? dbStore : localStore(readLocal()), qs: [string, string | null][] = JSON.parse(readFileSync(at("./questions.json"), "utf8")), good: number[] = [], bad: number[] = [];
    let hit = 0;
    for (const [q, want] of qs) {
      const out = await search(q, { embed, store, min: -1 }); (want ? good : bad).push(out[0].score);
      const ok = !want || out.some((r) => r.chunk_id === want); if (want && ok) hit++;
      console.log(`${want ? ok ? "O" : "X" : "-"} ${out[0].score.toFixed(3)} ${q} → ${out[0].chunk_id} ${out[0].section}`);
    }
    console.log(`맞는 청크가 3위 안: ${hit}/${good.length}. 관련 질문 최저 ${Math.min(...good).toFixed(3)}, 무관한 질문 최고 ${Math.max(...bad).toFixed(3)} → 그 사이 값을 lib.ts의 MIN_SCORE로 정하세요`);
  } else { console.log("사용법: cli.ts index | search \"질문\" | eval | sql  [--local] [--admin] [--json]"); process.exitCode = 2; }
} catch (e) {
  console.error(e instanceof RagError ? `${e.message} (${e.code}${e.detail ? ": " + e.detail : ""})` : `실패: ${(e as Error).message}`);
  process.exitCode = 1;
}
