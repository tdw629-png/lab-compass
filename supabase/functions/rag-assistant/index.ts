// rag-assistant: 지식베이스에 근거해 답하는 AI 도우미 (POST {question})
//   → {status:"ok"|"no_context", answer, sources:[{id, doc_id, title, section, text, files, version, confirmed, score}], request_id}
//   실패: {status:"invalid_input"|"unauthorized"|"rate_limited"|"upstream_error"|"off", message, request_id}
//   {baseline:true, question} → 문서 없이 같은 모델만으로 답함(비교 평가용). x-cron-secret 필요
// - 질문과 답은 저장하거나 로그에 남기지 않음
// - 관리자 문서는 collect_admins에 있는 계정으로 로그인한 토큰일 때만 검색함
// - 키: Secrets의 GEMINI_API_KEY. 한도: rag_answer_allow(전체 1분 8회, 하루 500회, IP당 1시간 100회). 끄기: RAG_ASSISTANT=off
import { createClient } from "npm:@supabase/supabase-js@2";
import { gemini, MODEL, RagError, readQuestion, type Store } from "../rag-search/lib.ts";
import { accessOf, answer, geminiLlm, LlmError } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ORIGINS = ["https://labcompass-kr.github.io", ...(Deno.env.get("ASSISTANT_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
const key = Deno.env.get("GEMINI_API_KEY"), model = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite", backup = Deno.env.get("GEMINI_BACKUP_MODEL") ?? "gemini-3.5-flash";
const embed = gemini(key), llm = geminiLlm(key, [model, model, backup]);
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args); if (error) throw new Error(`${name}: ${error.message}`); return data as T;
}
const store: Store = {
  match: (vector, access, min, top) => rpc("rag_match", { p_embedding: JSON.stringify(vector), p_model: MODEL, p_access: access, p_min: min, p_top: top }),
  size: () => rpc("rag_size", { p_model: MODEL }),
};
async function isAdmin(token: string): Promise<boolean> {
  const { data: { user } } = await db.auth.getUser(token);
  return !!user && !!(await db.from("collect_admins").select("user_id").eq("user_id", user.id).maybeSingle()).data;
}
async function hash(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rag-assistant|" + t)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "", known = ORIGINS.includes(origin);
  const headers: Record<string, string> = { Vary: "Origin", ...(known ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" } : {}) };
  const request_id = crypto.randomUUID();
  const fail = (error: string, message: string, status: number) => Response.json({ status: error, message, request_id }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return fail("invalid_input", "POST만 지원해요", 405);
  if (origin && !known) return fail("unauthorized", "이 주소에서는 사용할 수 없어요", 403);
  if (Deno.env.get("RAG_ASSISTANT") === "off") return fail("off", "지금은 AI 도우미를 쉬고 있어요", 503);
  const raw = await req.text();
  if (raw.length > 4000) return fail("invalid_input", "요청이 너무 길어요", 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return fail("invalid_input", "요청 형식이 올바르지 않아요", 400); }
  try {
    if (body?.baseline === true) {
      if ((await db.rpc("collect_verify_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" })).data !== true) return fail("unauthorized", "권한이 없어요", 401);
      return Response.json({ status: "ok", answer: ((await llm(`연구실 비교 사이트 "랩나침반" 이용자의 질문에 한국어 1~5문장으로 답한다. JSON으로만 답한다: {"answer":"답"}\n질문: ${readQuestion(body.question)}`)) as any)?.answer, sources: [], request_id }, { headers });
    }
    readQuestion(body?.question); // 잘못된 질문은 한도에 세지 않음
    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim();
    const pass = await rpc<string>("rag_answer_allow", { p_ip_hash: await hash(ip) });
    if (pass !== "ok") return fail("rate_limited", pass === "daily" ? "오늘 AI 도우미 사용량이 다 찼어요. 내일 다시 이용해 주세요" : pass === "ip" ? "질문이 너무 많아요. 1시간 뒤 다시 시도해 주세요" : "지금 질문이 몰렸어요. 1분 뒤 다시 시도해 주세요", 429);
    const access = await accessOf(req.headers.get("authorization"), isAdmin);
    return Response.json({ ...await answer(body.question, { embed, store, llm, access }), request_id }, { headers });
  } catch (e) {
    if (e instanceof RagError) { if (e.status >= 500) console.error("rag-assistant", request_id, e.code, e.detail); return fail(e.status >= 500 ? "upstream_error" : "invalid_input", e.status >= 500 ? "지금은 답할 수 없어요. 잠시 후 다시 시도해 주세요" : e.message, e.status); }
    console.error("rag-assistant", request_id, e instanceof LlmError ? "llm " + e.message : (e as Error).message);
    return fail("upstream_error", "지금은 답할 수 없어요. 잠시 후 다시 시도해 주세요", 502);
  }
});
