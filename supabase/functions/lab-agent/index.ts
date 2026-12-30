// lab-agent: 연구실 탐색 Agent의 다음 행동을 AI가 고르게 함 (POST)
// - 브라우저(agent.js)가 지금까지의 결과를 짧게 보내면, 허용된 도구 하나와 입력값·이유를 돌려줌. 도구는 브라우저가 실행함
// - 자료를 바꾸지 않고, 요청 문장을 저장하거나 로그에 남기지 않음. 실패하면 브라우저가 정해진 규칙으로 이어서 실행함
// - AI 키: Secrets의 GEMINI_API_KEY. 한도: agent_allow(1분 8회, 하루 600회, IP당 1시간 200회). 끄기: LAB_AGENT_AI=off
import { createClient } from "npm:@supabase/supabase-js@2";
import { allowed, check, declarations, prompt, readState } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
const fail = (error: string, status: number) => json({ ok: false, error }, status);
async function hash(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("lab-agent|" + t)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("method", 405);
  const key = Deno.env.get("GEMINI_API_KEY"), model = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
  if (!key || Deno.env.get("LAB_AGENT_AI") === "off") return fail("ai_off", 503);
  const raw = await req.text();
  if (raw.length > 6000) return fail("too_long", 413);
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail("invalid_json", 400); }
  const s = readState(body);
  if (!s) return fail("empty_input", 400);
  const names = allowed(s);
  if (!names.length) return fail("nothing_to_do", 400);

  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim();
  const { data: pass, error } = await db.rpc("agent_allow", { p_ip_hash: await hash(ip) });
  if (error) return fail("limit_check_failed", 503);
  if (pass !== "ok") return fail("rate_limited", 429);

  // 전체 7초 안에서 최대 두 번. 답이 규칙에 맞지 않으면 쓰지 않음
  const start = Date.now();
  let code = "bad_ai_output";
  for (let i = 0; i < 2; i++) {
    const left = 7000 - (Date.now() - start);
    if (left < 1500) break;
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: AbortSignal.timeout(left), headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt(s) }] }], tools: [{ functionDeclarations: declarations(names) }],
          toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: names } }, generationConfig: { temperature: 0 } }),
      });
      if (!res.ok) { code = "upstream_" + res.status; console.error("lab-agent", code); if (res.status < 500) break; continue; }
      const out = await res.json();
      const call = out?.candidates?.[0]?.content?.parts?.find((p: { functionCall?: unknown }) => p.functionCall)?.functionCall;
      const act = check(s, call?.name, call?.args);
      if (act) return json({ ok: true, ...act, ms: Date.now() - start });
      code = "bad_ai_output"; console.warn("lab-agent rejected", names.includes(call?.name) ? call.name : "unknown");
    } catch (e) { code = (e as Error)?.name === "TimeoutError" ? "timeout" : "ai_error"; }
  }
  return fail(code, 502);
});
