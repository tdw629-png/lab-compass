// collect-new: PubMed에 새로 등록된 국내 대학 소속 논문을 찾아 95번 표(새논문)에 붙임. Cron 전용(x-cron-secret), 하루 한 번
// - 마지막으로 끝낸 날의 이틀 전부터 오늘까지 다시 살펴, 늦게 올라온 논문도 놓치지 않음
// - DOI나 PMID가 이미 있는 논문은 넣지 않음. 교수와는 연결하지 않음(같은 이름이 많아 대학까지만)
// - 넣은 논문의 원문 공개 여부는 collect-oa·collect-pmc가 이어서 확인
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Paper, parseArticles, ymd } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const API = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/", MAX = 4000, PER = 200;
let calls = 0;
async function ncbi(path: string, form: Record<string, string>): Promise<string> {
  for (let a = 0;; a++) {
    calls++;
    try {
      const r = await fetch(API + path, { method: "POST", body: new URLSearchParams({ db: "pubmed", tool: "labcompass", ...form }), signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.text();
      await r.body?.cancel(); throw new Error("PubMed HTTP " + r.status);
    } catch (e) { if (a >= 3) throw e; await wait(1500 * (a + 1)); }
  }
}
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args); if (error) throw new Error(`${name}: ${error.message}`); return data as T;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "POST만 지원합니다" }, { status: 405 });
  if ((await db.rpc("collect_verify_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" })).data !== true) return Response.json({ error: "권한이 없습니다" }, { status: 401 });
  const claim = await rpc<{ state: string; since: string }>("new_claim");
  if (claim.state !== "ok") return Response.json({ status: "skipped", why: claim.state });
  const { data: log } = await db.from("collect_logs").insert({ mode: "new" }).select("id").single();
  const started = Date.now(), today = new Date(); calls = 0;
  let requested = 0, korean = 0, added = 0, dup = 0, status = "success", error: string | null = null;
  try {
    const found = JSON.parse(await ncbi("esearch.fcgi", { term: "Korea[Affiliation]", retmode: "json", retmax: String(MAX), sort: "pub_date", datetype: "edat", mindate: claim.since.replaceAll("-", "/"), maxdate: ymd(new Date(today.getTime() + 86400000)) }));
    const ids = (found?.esearchresult?.idlist ?? []) as string[], count = Number(found?.esearchresult?.count);
    if (!Number.isInteger(count) || found?.esearchresult?.ERROR) throw new Error("PubMed 검색 응답이 예상과 다름");
    const have = new Set(await rpc<string[]>("new_have", { p_pmids: ids })), todo = ids.filter((x) => /^\d{1,9}$/.test(x) && !have.has(x));
    const papers: Paper[] = []; let done = 0;
    for (; done < todo.length && Date.now() - started < 80_000; done += PER) {
      const part = todo.slice(done, done + PER), r = parseArticles(await ncbi("efetch.fcgi", { id: part.join(","), retmode: "xml" }));
      if (!r.total) throw new Error("PubMed 상세 응답이 비어 있음");
      requested += r.total; papers.push(...r.papers); await wait(400);
    }
    korean = papers.length;
    const whole = done >= todo.length && count <= ids.length; if (!whole) status = "partial";
    if (papers.length) {
      const known = new Set<string>(), field: Record<string, string> = {};
      const key = { p_dois: papers.map((p) => p.doi).filter(Boolean), p_pmids: papers.map((p) => p.pmid), p_journals: [...new Set(papers.map((p) => p.journal))] };
      for (const [a, b] of [[22, 25], [26, 31], [32, 34], [35, 37], [72, 79]]) {
        const r = await rpc<{ known: string[]; field: Record<string, string> }>("new_match", { ...key, p_from: a, p_to: b });
        r.known.forEach((k) => known.add(k)); for (const [j, c] of Object.entries(r.field)) field[j] ??= c;
      }
      const seen = new Set<string>(), fresh = papers.filter((p) => { const k = [p.pmid, p.doi].filter(Boolean); if (k.some((x) => known.has(x) || seen.has(x))) return false; k.forEach((x) => seen.add(x)); return true; });
      dup = papers.length - fresh.length;
      fresh.sort((a, b) => Number(a.pmid) - Number(b.pmid));
      if (fresh.length) added = await rpc<number>("new_save", { p_rows: fresh.map((p) => p.row), p_codes: fresh.map((p) => field[p.journal] ?? "k").join("") });
    }
    if (whole) await rpc("new_finish", { p_day: today.toISOString().slice(0, 10) });
    if (!korean && status === "success") status = "no_data";
  } catch (e) { error = (e as Error).message.slice(0, 300); status = "failed"; }
  await db.rpc("new_release");
  const result = { status, requested, found: korean, not_found: requested - korean, changed: added, rejected: dup, failed: 0, api_calls: calls, error };
  if (log) await db.from("collect_logs").update({ ...result, samples: { job: "new", since: claim.since, added, already: dup }, finished_at: new Date().toISOString() }).eq("id", log.id);
  return Response.json(result, { status: status === "failed" ? 502 : 200 });
});
