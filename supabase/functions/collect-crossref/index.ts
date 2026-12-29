// collect-crossref: 논문 인용 수와 철회·정정 공지를 Crossref에서 자동 수집
// 호출 권한: Cron(x-cron-secret, Vault) 또는 관리자 로그인 토큰. 둘 다 아니면 401
//   {mode:"hourly"}            가장 오래전에 확인한 논문부터 1,000편
//   {mode:"retry"}             실패한 논문만 다시
//   {mode:"dois", dois:[...]}  지정한 논문만 다시(최대 200편)
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanDois, type Item, parseWork, type Saved } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ORIGINS = ["https://labcompass-kr.github.io", ...(Deno.env.get("COLLECT_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean)];
const PER_RUN = 1000 /* PostgREST가 한 번에 돌려주는 최대 행 수 */, BATCH = 100, MAX_CALLS = 40, TIME_BUDGET = 100_000, RETRY_WAIT = [1000, 3000, 9000];
const mailto = Deno.env.get("CROSSREF_MAILTO"); // 선택: Crossref가 권하는 연락 메일(Secrets)
const UA = `LabCompass/0.1 (https://github.com/tdw629-png/lab-compass${mailto ? `; mailto:${mailto}` : ""})`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ApiError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly status = 0, readonly after = 0) { super(message); }
}
class Stop extends Error {} // 시간·호출 상한. 남은 논문은 다음 실행에서 이어서 받는다

async function request(dois: string[]): Promise<Item[]> {
  const url = `https://api.crossref.org/works?rows=${dois.length}&select=DOI,title,is-referenced-by-count,updated-by&filter=${dois.map((d) => "doi:" + encodeURIComponent(d)).join(",")}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(25_000) });
  } catch (e) {
    throw new ApiError((e as Error).name === "TimeoutError" ? "Crossref 응답 시간 초과" : "Crossref 연결 실패", true);
  }
  if (!res.ok) {
    await res.body?.cancel();
    const after = Math.min(Number(res.headers.get("retry-after")) || 0, 20) * 1000;
    throw new ApiError(`Crossref 오류 HTTP ${res.status}`, res.status === 429 || res.status >= 500, res.status, after);
  }
  const body = await res.json().catch(() => null);
  const items = body?.message?.items, total = body?.message?.["total-results"];
  if (body?.status !== "ok" || !Array.isArray(items) || !Number.isInteger(total)) throw new ApiError("Crossref 응답 형식이 다름", true);
  if (items.length < Math.min(total, dois.length)) throw new ApiError(`건수 불일치: ${total}건 중 ${items.length}건만 옴`, true);
  if (dois.length >= 20 && items.length === 0) throw new ApiError("묶음 전체가 비어 있어 저장하지 않음", true);
  return items;
}

type Sample = { doi: string; reason: string };
class Run {
  calls = 0; found = 0; notFound = 0; changed = 0; rejected = 0; failed = 0;
  samples: Sample[] = [];
  lastError = "";
  readonly started = Date.now();
  note(doi: string, reason: string) { if (this.samples.length < 30) this.samples.push({ doi, reason }); }

  private async call(dois: string[]): Promise<Item[]> {
    for (let attempt = 0;; attempt++) {
      if (this.calls >= MAX_CALLS || Date.now() - this.started > TIME_BUDGET) throw new Stop();
      this.calls++;
      try { return await request(dois); } catch (e) {
        const err = e as ApiError;
        if (!err.retryable || attempt >= RETRY_WAIT.length) throw attempt ? new ApiError(`${err.message} (재시도 ${attempt}회 후 실패)`, false, err.status) : err;
        await wait(Math.max(RETRY_WAIT[attempt], err.after ?? 0));
      }
    }
  }

  /** 묶음 하나를 받아 저장한다. DOI 하나가 잘못돼 400이 나면 반으로 나눠 문제의 DOI만 골라낸다. */
  async batch(dois: string[]): Promise<void> {
    let items: Item[];
    try { items = await this.call(dois); } catch (e) {
      if (e instanceof Stop) throw e;
      const err = e as ApiError;
      if (err.status === 400 && dois.length > 1) {
        const mid = dois.length >> 1;
        await this.batch(dois.slice(0, mid));
        return await this.batch(dois.slice(mid));
      }
      return await this.fail(dois, err.message);
    }
    const want = new Set(dois), rows = new Map<string, Saved>(), bad = new Set<string>();
    for (const it of items) {
      const r = parseWork(it, want);
      if (r.ok) rows.set(r.row.d, r.row);
      else { this.rejected++; this.note(r.doi, r.reason); if (want.has(r.doi)) bad.add(r.doi); }
    }
    // 이상한 값이 온 논문은 저장하지 않고 실패로 남겨 재수집 대상이 되게 한다.
    const missing = dois.filter((d) => !rows.has(d) && !bad.has(d));
    const { data, error } = await db.rpc("crossref_save", { p_rows: [...rows.values(), ...missing.map((d) => ({ d, f: false }))] });
    if (error) return await this.fail(dois, `DB 저장 실패: ${error.message}`);
    this.found += rows.size; this.notFound += missing.length; this.changed += data as number;
    if (bad.size) await db.rpc("crossref_fail", { p_dois: [...bad], p_error: "값 검증 실패" });
  }

  private async fail(dois: string[], message: string) {
    this.failed += dois.length; this.lastError = message; this.note(dois[0], `${message}${dois.length > 1 ? ` 외 ${dois.length - 1}편` : ""}`);
    await db.rpc("crossref_fail", { p_dois: dois, p_error: message });
  }
}

async function authorized(req: Request): Promise<boolean> {
  const secret = req.headers.get("x-cron-secret");
  if (secret) return (await db.rpc("collect_verify_secret", { p_secret: secret })).data === true;
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) return false;
  return !!(await db.from("collect_admins").select("user_id").eq("user_id", user.id).maybeSingle()).data;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers: Record<string, string> = { Vary: "Origin", ...(ORIGINS.includes(origin) ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" } : {}) };
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({ error: "POST만 지원합니다" }, 405);
  if (!(await authorized(req))) return reply({ error: "권한이 없습니다" }, 401);

  const body = await req.json().catch(() => ({}));
  const mode = body.mode as string;
  if (!["hourly", "retry", "dois"].includes(mode)) return reply({ error: "mode는 hourly, retry, dois 중 하나여야 합니다" }, 400);
  const wanted = mode === "dois" ? cleanDois(body.dois) : null;
  if (wanted && (!wanted.length || wanted.length > 200)) return reply({ error: "올바른 DOI를 1~200개 보내 주세요" }, 400);

  await db.from("collect_logs").update({ status: "failed", finished_at: new Date().toISOString(), error: "함수가 끝나기 전에 중단됨" })
    .eq("status", "running").lt("started_at", new Date(Date.now() - 600_000).toISOString());
  const { data: log, error: logError } = await db.from("collect_logs").insert({ mode }).select("id").single();
  if (logError) return reply({ error: "로그를 만들지 못했습니다" }, 500);

  const run = new Run();
  let requested = 0, status = "success", error: string | null = null;
  try {
    if (mode === "hourly") {
      const { error: e } = await db.rpc("crossref_sync_targets");
      if (e) throw new Error(`대상 갱신 실패: ${e.message}`);
    }
    const { data, error: e } = await db.rpc("crossref_pick", { p_n: PER_RUN, p_mode: mode, p_dois: wanted });
    if (e) throw new Error(`대상 선택 실패: ${e.message}`);
    const dois = data as string[];
    requested = dois.length;
    try {
      for (let i = 0; i < dois.length; i += BATCH) { if (i) await wait(300); await run.batch(dois.slice(i, i + BATCH)); }
    } catch (x) {
      if (!(x instanceof Stop)) throw x;
      status = "partial"; error = "시간 또는 호출 상한에 닿아 남은 논문은 다음 실행에서 이어집니다";
    }
    if (!requested) { status = "no_data"; error = mode === "retry" ? "다시 받을 실패 기록이 없음" : mode === "dois" ? "등록된 논문 중에 해당 DOI가 없음" : "확인할 논문이 없음"; }
    else if (run.failed) { status = run.found + run.notFound ? "partial" : "failed"; error = run.lastError; }
  } catch (e) {
    status = "failed"; error = (e as Error).message;
  }
  const result = { status, requested, found: run.found, not_found: run.notFound, changed: run.changed, rejected: run.rejected, failed: run.failed, api_calls: run.calls, error };
  await db.from("collect_logs").update({ ...result, finished_at: new Date().toISOString(), samples: run.samples.length ? run.samples : null }).eq("id", log.id);
  return reply({ log_id: log.id, ...result }, status === "failed" ? 502 : 200);
});
