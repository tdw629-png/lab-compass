// rag-search: 지식베이스(rag/knowledge.json) 검색 (POST)
//   {question}                 → 관련 문서 상위 3개. 누구나, public 문서만
//   {question, access:"admin", min, top} → 관리자 문서 포함, 기준 점수와 개수 지정(평가용). x-cron-secret 필요
//   {action:"embed"}           → 아직 벡터가 없는 청크를 임베딩. x-cron-secret 필요
// - 임베딩 키: Secrets의 GEMINI_API_KEY. 질문은 저장하거나 로그에 남기지 않음
// - 한도: rag_allow(전체 1분 30회, 하루 500회, IP당 1시간 100회)
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Access, DIM, gemini, MODEL, RagError, readQuestion, search, type Store } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
const fail = (error: string, message: string, status: number) => json({ ok: false, error, message, results: [] }, status);
const embed = gemini(Deno.env.get("GEMINI_API_KEY"));
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args); if (error) throw new Error(`${name}: ${error.message}`); return data as T;
}
const store: Store = {
  match: (vector, access, min, top) => rpc("rag_match", { p_embedding: JSON.stringify(vector), p_model: MODEL, p_access: access, p_min: min, p_top: top }),
  size: () => rpc("rag_size", { p_model: MODEL }),
};
async function hash(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rag-search|" + t)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const trusted = async (req: Request) => (await db.rpc("collect_verify_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" })).data === true;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("method", "POST만 지원해요", 405);
  const raw = await req.text();
  if (raw.length > 4000) return fail("too_long", "요청이 너무 길어요", 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return fail("invalid_json", "요청 형식이 올바르지 않아요", 400); }
  try {
    const inner = body?.action === "embed" || body?.access === "admin" || body?.min !== undefined || body?.top !== undefined;
    if (inner && !await trusted(req)) return fail("unauthorized", "권한이 없어요", 401);
    if (body?.action === "embed") {
      const todo = await rpc<{ id: string; text_hash: string; embedding_text: string }[]>("rag_pending", { p_n: 200 });
      const vectors = todo.length ? await embed(todo.map((r) => r.embedding_text)) : [];
      const saved = todo.length ? await rpc<number>("rag_save", { p_model: MODEL, p_rows: todo.map((r, i) => ({ id: r.id, text_hash: r.text_hash, embedding: JSON.stringify(vectors[i]) })) }) : 0;
      return json({ ok: true, model: MODEL, dim: DIM, embedded: saved, total: await store.size() });
    }
    const question = readQuestion(body?.question); // 잘못된 질문은 한도에 세지 않음
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim();
    if (!inner && await rpc<string>("rag_allow", { p_ip_hash: await hash(ip) }) !== "ok") return fail("rate_limited", "요청이 많아요. 잠시 후 다시 시도해 주세요", 429);
    const access: Access[] = body?.access === "admin" ? ["public", "admin"] : ["public"];
    return json({ ok: true, model: MODEL, dim: DIM, results: await search(question, { embed, store, access, ...(inner ? { min: Number(body.min ?? -1), top: Number(body.top ?? 3) } : {}) }) });
  } catch (e) {
    if (e instanceof RagError) { if (e.status >= 500) console.error("rag-search", e.code, e.detail); return fail(e.code, e.message, e.status); }
    console.error("rag-search", (e as Error).message);
    return fail("search_failed", "지금은 검색할 수 없어요. 잠시 후 다시 시도해 주세요", 503);
  }
});
