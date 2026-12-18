// 공통: CORS, JSON 응답, 10초 타임아웃 fetch, service_role 클라이언트
import { createClient } from "npm:@supabase/supabase-js@2";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

export const TIMEOUT_MS = 10_000;

export class UpstreamError extends Error {
  constructor(public code: "timeout" | "rate_limited" | "upstream_error", public status?: number) {
    super(code);
  }
}

export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (res.status === 429) throw new UpstreamError("rate_limited", 429);
    if (!res.ok) {
      // 원인 파악용 로그 (키 값은 남기지 않음)
      const host = new URL(url).host;
      const snippet = (await res.text().catch(() => "")).slice(0, 300);
      console.error(`upstream ${host} status=${res.status} body=${snippet}`);
      throw new UpstreamError("upstream_error", res.status);
    }
    return res;
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    if (e instanceof DOMException && e.name === "AbortError") throw new UpstreamError("timeout");
    console.error(`upstream network error: ${(e as Error)?.message ?? e}`);
    throw new UpstreamError("upstream_error");
  } finally {
    clearTimeout(timer);
  }
}

// 429(호출 한도)면 1.5초 쉬고 한 번만 다시 시도. 전체 시간은 10초를 넘기지 않음
export async function fetchWithRetry(url: string, init: RequestInit = {}): Promise<Response> {
  const started = Date.now();
  try {
    return await fetchWithTimeout(url, init);
  } catch (e) {
    const remaining = TIMEOUT_MS - (Date.now() - started) - 1500;
    if (e instanceof UpstreamError && e.code === "rate_limited" && remaining > 2000) {
      await new Promise((r) => setTimeout(r, 1500));
      return await fetchWithTimeout(url, init, remaining);
    }
    throw e;
  }
}

// HTML 엔티티와 태그 제거 (Crossref 초록·제목용)
export function cleanText(s?: string | null): string | null {
  if (!s) return null;
  let t = s;
  for (let i = 0; i < 2; i++) {
    t = t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
  }
  t = t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return t || null;
}

export const FRIENDLY = "지금은 데이터를 불러올 수 없어요. 잠시 후 다시 시도해 주세요";

// Supabase가 Edge Function에 자동으로 넣어 주는 환경변수 사용 (키 값을 코드에 쓰지 않음)
export function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

// 입력 읽기: GET 쿼리스트링 또는 POST JSON
export async function readParams(req: Request): Promise<Record<string, string>> {
  const url = new URL(req.url);
  const out: Record<string, string> = Object.fromEntries(url.searchParams.entries());
  if (req.method === "POST") {
    try {
      const body = await req.json();
      for (const [k, v] of Object.entries(body ?? {})) if (v !== undefined && v !== null) out[k] = String(v);
    } catch { /* 빈 본문 허용 */ }
  }
  return out;
}

// 빈 값·공백·특수문자만 있는 입력 거부
export function isMeaningful(s: string | undefined): s is string {
  if (!s) return false;
  return /[\p{L}\p{N}]/u.test(s.trim());
}
