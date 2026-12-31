// collect-oa: 논문에 공개 원문이 있는지 Semantic Scholar에서 미리 확인(Cron 전용)
// - PDF를 실제로 받을 수 있는 주소만 "사이트에서 열기"(1), 막혀 있지만 출판사가 무료로 공개한 논문은 "출판사에서 보기"(2)
// - 원문 파일은 저장하지 않음. 이용자가 열 때 original-fetch가 받음. 출판사 차단은 우회하지 않음
import { createClient } from "npm:@supabase/supabase-js@2";
import { classify, type Host, hostOf, pair, trust } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const S2 = "https://api.semanticscholar.org/graph/v1/paper/batch?fields=externalIds,isOpenAccess,openAccessPdf";
const UA = { "User-Agent": "Mozilla/5.0 (compatible; LabCompass/1.0; +open-access viewer)", "Accept": "application/json, text/html, application/pdf;q=0.9" };
const BATCH = 500, TIME_BUDGET = 85_000, PROBE_PER_BATCH = 24, GAP = 3000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Row = { t: number; i: number; doi: string | null; again: boolean };

class Busy extends Error {}
let calls = 0;
/** 키 없이 쓰는 공용 한도라 429가 자주 온다. 천천히 몇 번 더 시도하고, 안 되면 다음 실행에 맡긴다. */
async function lookup(dois: string[], left: () => number): Promise<Map<string, any>> {
  for (let a = 0;; a++) {
    calls++;
    let why = "";
    try {
      const r = await fetch(S2, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: dois.map((d) => "DOI:" + d) }), signal: AbortSignal.timeout(30_000) });
      if (r.ok) {
        const j = await r.json();
        if (!Array.isArray(j)) throw new Error("응답 형식이 예상과 다름");
        return pair(dois, j);
      }
      await r.body?.cancel();
      if (r.status !== 429 && r.status < 500) throw new Error(`Semantic Scholar 오류 HTTP ${r.status}`);
      why = "HTTP " + r.status;
    } catch (e) {
      if (!/TimeoutError|TypeError/.test((e as Error).name)) throw e;
      why = (e as Error).name;
    }
    const pause = Math.min(3000 * (a + 1), 12_000);
    if (a >= 6 || left() < pause + 15_000) throw new Busy(`Semantic Scholar 공용 한도가 붐비어 다음 실행에서 이어감 (${why})`);
    await wait(pause);
  }
}
async function isPdf(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { redirect: "follow", headers: UA, signal: AbortSignal.timeout(12_000) });
    if (!r.ok || !r.body) { await r.body?.cancel(); return false; }
    const rd = r.body.getReader(); let head = "";
    while (head.length < 5) { const { done, value } = await rd.read(); if (done) break; head += String.fromCharCode(...value.slice(0, 5)); }
    await rd.cancel();
    return head.startsWith("%PDF-");
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "POST만 지원합니다" }, { status: 405 });
  if ((await db.rpc("collect_verify_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" })).data !== true) return Response.json({ error: "권한이 없습니다" }, { status: 401 });
  const { data: claim } = await db.rpc("oa_claim");
  if (claim !== "ok") return Response.json({ status: "skipped", why: claim });

  calls = 0;
  const started = Date.now(), left = () => TIME_BUDGET - (Date.now() - started);
  const { data: log } = await db.from("collect_logs").insert({ mode: "oa" }).select("id").single();
  const hosts = new Map<string, Host>();
  const sum = { requested: 0, found: 0, not_found: 0, changed: 0, failed: 0 };
  let status = "success", error: string | null = null;
  try {
    const { data: hs, error: he } = await db.from("oa_hosts").select("host,ok,bad").order("checked_at", { ascending: false }).limit(1000);
    if (he) throw new Error("주소 목록을 읽지 못함: " + he.message);
    for (const h of hs) hosts.set(h.host, { ok: h.ok, bad: h.bad });
    while (left() > 35_000) {
      const { data, error: ne } = await db.rpc("oa_next", { p_n: BATCH });
      if (ne) throw new Error("대상을 고르지 못함: " + ne.message);
      const rows = data as Row[], again = !!rows[0]?.again;
      if (!rows.length) { if (!sum.requested) { status = "no_data"; error = "확인할 논문이 없음"; } break; }
      const dois = [...new Set(rows.flatMap((r) => (r.doi ? [r.doi] : [])))];
      const got = dois.length ? await lookup(dois, left) : new Map<string, any>();
      const res = new Map(dois.map((d) => {
        const c = classify(got.get(d));
        if (got.get(d) === undefined && !again) c.f = "4"; // 응답에서 빠진 논문은 "없음"으로 단정하지 않고 나중에 한 번 더 확인
        return [d, c] as const;
      }));

      // 처음 보는 주소는 조금씩 실제로 받아 보고 판단한다.
      const tally = new Map<string, Host>(), jobs: { d: string; h: string; u: string }[] = [], picked = new Map<string, number>();
      for (const [d, r] of res) if (r.f === "?") {
        const h = hostOf(r.u!), t = trust(hosts.get(h));
        if (t !== "unknown") { r.f = t === "yes" ? "1" : r.alt; continue; }
        const n = picked.get(h) ?? 0;
        if (n < 4 && jobs.length < (again ? 60 : PROBE_PER_BATCH)) { picked.set(h, n + 1); jobs.push({ d, h, u: r.u! }); }
        else r.f = again ? r.alt : r.alt === "2" ? "3" : "4"; // 판단을 미뤘다가 한 번 더 확인
      }
      let k = 0;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (k < jobs.length) {
          const j = jobs[k++], good = await isPdf(j.u), x = tally.get(j.h) ?? { ok: 0, bad: 0 }, y = hosts.get(j.h) ?? { ok: 0, bad: 0 };
          good ? (x.ok++, y.ok++) : (x.bad++, y.bad++); tally.set(j.h, x); hosts.set(j.h, y);
          const r = res.get(j.d)!; r.f = good ? "1" : r.alt;
        }
      }));
      const out = rows.map((r) => { const c = r.doi ? res.get(r.doi)! : null; return { t: r.t, i: r.i, d: r.doi, f: c ? c.f : "0", ...(c?.f === "1" ? { u: c.u, s: c.s, l: c.l } : {}) }; });
      const { error: se } = await db.rpc("oa_save", { p_rows: out, p_hosts: [...tally].map(([h, v]) => ({ h, ...v })) });
      if (se) { sum.failed += rows.length; throw new Error("저장 실패: " + se.message); }
      sum.requested += rows.length;
      for (const o of out) o.f === "0" || o.f === "4" ? sum.not_found++ : (sum.found++, o.f === "1" && sum.changed++);
      await wait(GAP);
    }
  } catch (e) {
    error = (e as Error).message;
    // 공용 한도가 붐빈 것은 실패가 아니라 다음에 이어가면 되는 상황이다.
    status = e instanceof Busy ? "partial" : "failed";
  }
  await db.rpc("oa_release");
  const result = { status, ...sum, api_calls: calls, error };
  if (log) await db.from("collect_logs").update({ ...result, finished_at: new Date().toISOString() }).eq("id", log.id);
  return Response.json(result, { status: status === "failed" ? 502 : 200 });
});
