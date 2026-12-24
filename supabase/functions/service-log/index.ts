// service-log: 브라우저 로그를 검사해 service_logs에 저장
//   POST {events:[{event, level, page, duration_ms?, code?, source?, occurred_at?}]}  (한 번에 최대 20건, 8KB)
// 비밀 키는 Supabase가 이 함수에 넣어 주는 환경변수로만 읽음. 코드·GitHub에 쓰지 않음
// 배포: verify_jwt = false (publishable 키는 JWT가 아니므로 아래 allowedKeys()로 직접 확인)

const ORIGINS = (Deno.env.get("LOG_ALLOWED_ORIGINS") ?? "https://labcompass-kr.github.io").split(",").map((s) => s.trim()).filter(Boolean);
const MAX_BYTES = 8 * 1024, MAX_EVENTS = 20, MAX_REQ_PER_MIN = 300;

const PAGES = new Set(["home", "labs", "people", "career", "lab_all", "schools", "ust", "school_all", "papers", "patents", "projects", "work_all",
  "notices", "admit", "seasons", "recruit_all", "stats", "all", "saved", "compare", "study"]);
const words = (s: string) => new RegExp(`^(?:${s})$`);
const ERROR_CLASS = words("Error|TypeError|ReferenceError|RangeError|SyntaxError|URIError|EvalError|AggregateError|DOMException|QuotaExceededError|NetworkError|SecurityError|NotAllowedError|InvalidStateError|DataCloneError|script_load|other");

// 이벤트 허용 목록: 레벨, code 형식, source 형식. 목록에 없는 이벤트와 값은 저장하지 않음
type Rule = { levels: string[]; code?: RegExp; source?: RegExp };
const EVENTS: Record<string, Rule> = {
  app_ready: { levels: ["info"] },
  page_view: { levels: ["info"] },
  search_run: { levels: ["info"], code: words("query|browse") },
  detail_open: { levels: ["info"] },
  feature_run: { levels: ["info"], code: words("ai_question|evidence_search|notebook_ask|translate|mail_draft|mail_copy|pdf_save|patent_open|original_open") },
  ai_answer: { levels: ["info"], code: words("summary|translation|prerequisites|glossary|ask") },
  record_save: { levels: ["info"], code: words("saved_add|saved_remove|compare_add|compare_remove|note|ai_talk|backup_export|backup_import") },
  record_save_failed: { levels: ["error"], code: words("saved_add|saved_remove|compare_add|compare_remove|note|ai_talk|backup_export|backup_import") },
  api_error: { levels: ["warn", "error"], code: words("timeout|network|bad_response|http_[1-5]\\d\\d"), source: words("lc_api|ai-read|data_file") },
  app_error: { levels: ["error"], code: ERROR_CLASS, source: words("(?:index\\.html|log\\.js|lcmcp\\.js|reader\\.js|supabase-config\\.js)(?::\\d{1,6})?|search|worker") },
};
const FIELDS = new Set(["event", "level", "page", "duration_ms", "code", "source", "occurred_at"]);

type Row = { event_name: string; level: string; page: string; duration_ms: number | null; code: string | null; source: string | null; occurred_at: string };
export function checkEvent(e: unknown, now = Date.now()): Row | null {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const v = e as Record<string, unknown>;
  if (Object.keys(v).some((k) => !FIELDS.has(k))) return null; // 정해진 항목 외의 값이 있으면 거부
  if (typeof v.event !== "string" || !Object.hasOwn(EVENTS, v.event)) return null;
  const rule = EVENTS[v.event];
  if (typeof v.level !== "string" || !rule.levels.includes(v.level)) return null;
  if (typeof v.page !== "string" || !PAGES.has(v.page)) return null;
  const d = v.duration_ms ?? null;
  if (d !== null && (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 600_000)) return null;
  const text = (x: unknown, re?: RegExp): string | null | undefined => x == null ? null : typeof x === "string" && x.length <= 40 && re?.test(x) ? x : undefined;
  const code = text(v.code, rule.code), source = text(v.source, rule.source);
  if (code === undefined || source === undefined) return null;
  // 기기 시계가 틀렸으면(하루 이상 과거, 5분 이상 미래) 받은 시각을 씀
  const t = typeof v.occurred_at === "string" && v.occurred_at.length <= 30 ? Date.parse(v.occurred_at) : NaN;
  const at = t > now - 86_400_000 && t < now + 300_000 ? t : now;
  return { event_name: v.event, level: v.level, page: v.page, duration_ms: d as number | null, code, source, occurred_at: new Date(at).toISOString() };
}

function dict(name: string): Record<string, string> { try { return JSON.parse(Deno.env.get(name) ?? "{}") ?? {}; } catch { return {}; } }
const allowedKeys = () => [...Object.values(dict("SUPABASE_PUBLISHABLE_KEYS")), Deno.env.get("SUPABASE_ANON_KEY")].filter(Boolean);

async function readLimited(req: Request): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  if (!req.body) return "";
  const parts: Uint8Array[] = []; let n = 0;
  for await (const c of req.body) { n += c.length; if (n > MAX_BYTES) return null; parts.push(c); }
  const all = new Uint8Array(n); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return new TextDecoder().decode(all);
}

// IP는 저장하지 않음. 비밀 값과 날짜를 섞은 해시로 바꿔 빈도 계산에만 쓰고 날마다 달라짐
async function ipHash(req: Request, secret: string): Promise<string> {
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim().slice(0, 64);
  const enc = new TextEncoder(), day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`service-log|${day}|${ip}`)));
  return [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 잘못된 요청이 몰릴 때 DB까지 가지 않게 하는 1차 제한 (함수 인스턴스별). 정확한 제한은 log_write()가 함
const seen = new Map<string, number>(); let minute = 0;
function tooMany(hash: string): boolean {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) { seen.clear(); minute = m; }
  const n = (seen.get(hash) ?? 0) + 1; seen.set(hash, n);
  return n > MAX_REQ_PER_MIN;
}

export async function handler(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") ?? "", okOrigin = ORIGINS.includes(origin);
  const headers: Record<string, string> = { "Vary": "Origin", "Cache-Control": "no-store" };
  if (okOrigin) Object.assign(headers, { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "7200" });
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });

  if (!okOrigin) return reply(403, { ok: false, error: "origin_not_allowed" });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { ok: false, error: "method_not_allowed" });
  if (!allowedKeys().includes(req.headers.get("apikey") ?? "")) return reply(401, { ok: false, error: "invalid_key" });

  const url = Deno.env.get("SUPABASE_URL"), legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), secret = legacy || dict("SUPABASE_SECRET_KEYS").default;
  if (!url || !secret) return reply(503, { ok: false, error: "not_configured" });
  try {
    const hash = await ipHash(req, secret);
    if (tooMany(hash)) return reply(429, { ok: false, error: "rate_limited" });
    const raw = await readLimited(req);
    if (raw === null) return reply(413, { ok: false, error: "too_large" });
    let body: { events?: unknown };
    try { body = JSON.parse(raw); } catch { return reply(400, { ok: false, error: "invalid_json" }); }
    const list = body?.events;
    if (!Array.isArray(list) || !list.length || list.length > MAX_EVENTS) return reply(400, { ok: false, error: "invalid_events" });
    const rows = list.map((e) => checkEvent(e)).filter((r): r is Row => !!r);
    if (!rows.length) return reply(400, { ok: false, error: "no_valid_event", rejected: list.length });

    const res = await fetch(`${url}/rest/v1/rpc/log_write`, {
      method: "POST", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", apikey: secret, ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}) },
      body: JSON.stringify({ p_ip_hash: hash, p_rows: rows }),
    });
    const out = res.ok ? await res.json() : null;
    if (out === "limited") return reply(429, { ok: false, error: "rate_limited" });
    if (out !== "ok") { console.error("log_write failed", res.status); return reply(503, { ok: false, error: "store_failed" }); }
    return reply(200, { ok: true, saved: rows.length, rejected: list.length - rows.length });
  } catch (e) {
    console.error("service-log", (e as Error)?.name); // 요청 내용은 남기지 않음
    return reply(503, { ok: false, error: "store_failed" });
  }
}

Deno.serve(handler);
