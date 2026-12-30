// collect-pmc: 사이트에서 못 여는 논문 가운데 PMC(PubMed Central)에 공개 사본이 있는 것을 찾아 "원문 바로 보기"로 바꿈(Cron 전용)
// - 이용 허락이 CC 라이선스나 공공 영역이고, 철회되지 않았고, PDF가 있는 것만. 파일은 저장하지 않음(열 때 original-fetch가 받음)
// - 남는 시간에는 DOI가 없는 교수 연결 논문의 DOI를 제목으로 찾아 paper_ids에 넣음. papers 표는 바꾸지 않음
import { createClient } from "npm:@supabase/supabase-js@2";
import { Busy, findByTitle, pmcIds, pmcPdf } from "./lib.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function pool<T>(items: T[], n: number, run: (x: T) => Promise<void>) { let k = 0; await Promise.all(Array.from({ length: n }, async () => { while (k < items.length) await run(items[k++]); })); }
type Row = { t: number; i: number | null; pmid: string | null; doi: string | null; upto: number };

/** 번호를 PMC 번호로 바꾸고, 공개 PDF가 있는 행만 돌려줌 */
async function openRows(rows: Row[], sum: { api: number }): Promise<number[]> {
  const key = (r: Row) => (r.pmid ?? r.doi!).toLowerCase(), pmc = new Map<string, string>();
  const pm = [...new Set(rows.filter((r) => r.pmid).map(key))], dois = [...new Set(rows.filter((r) => !r.pmid).map(key))], jobs: string[][] = [];
  for (let k = 0; k < pm.length; k += 200) jobs.push(pm.slice(k, k + 200));
  for (let k = 0; k < dois.length; k += 100) jobs.push(dois.slice(k, k + 100));
  await pool(jobs, 2, async (ids) => {
    for (let a = 0;; a++) {
      sum.api++;
      try { for (const [q, v] of await pmcIds(ids)) pmc.set(q, v); break; } catch (e) { if (a >= 2) throw e instanceof Busy ? e : new Busy("PMC 번호 조회가 늦음"); await wait(2000 * (a + 1)); }
    }
    await wait(700); // 1초 3회 이하
  });
  const hit: number[] = [];
  await pool(rows.filter((r) => pmc.has(key(r))), 24, async (r) => {
    for (let a = 0; a < 2; a++) try { if (await pmcPdf(pmc.get(key(r))!, r.doi)) hit.push(r.i!); return; } catch { await wait(500); }
  });
  return hit;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "POST만 지원합니다" }, { status: 405 });
  if ((await db.rpc("collect_verify_secret", { p_secret: req.headers.get("x-cron-secret") ?? "" })).data !== true) return Response.json({ error: "권한이 없습니다" }, { status: 401 });
  if ((await db.rpc("pmc_claim")).data !== "ok") return Response.json({ status: "skipped" });
  const started = Date.now(), left = () => 100_000 - (Date.now() - started), sum = { api: 0 };
  const { data: log } = await db.from("collect_logs").insert({ mode: "oa" }).select("id").single();
  let requested = 0, opened = 0, titles = 0, found = 0, status = "success", error: string | null = null;
  try {
    // 1) PMC 확인
    while (left() > 55_000) {
      const { data, error: e } = await db.rpc("pmc_next", { p_n: 1500 }); if (e) throw new Error("대상을 고르지 못함: " + e.message);
      const all = data as Row[]; if (!all.length) break;
      const rows = all.filter((r) => r.i !== null), hit = await openRows(rows, sum);
      const { data: n, error: se } = await db.rpc("pmc_save", { p_t: all[0].t, p_upto: all[0].upto, p_rows: hit }); if (se) throw new Error("저장 실패: " + se.message);
      requested += rows.length; opened += n ?? 0;
    }
    // 2) DOI 없는 논문의 번호 찾기
    while (left() > 25_000) {
      const { data, error: e } = await db.rpc("title_next", { p_n: 40 }); if (e) throw new Error("대상을 고르지 못함: " + e.message);
      const list = data as { paper_id: string; title: string; year: number }[]; if (!list.length) break;
      const out: Record<string, unknown>[] = [], rows: Row[] = [];
      await pool(list, 4, async (p) => {
        sum.api++;
        try {
          const h = await findByTitle(p.title, p.year), [t, i] = p.paper_id.split("-").map(Number);
          out.push({ paper_id: p.paper_id, doi: h?.doi ?? null, src: h?.src ?? "title:none", checked_at: new Date().toISOString() });
          if (h) rows.push({ t, i, pmid: null, doi: h.doi, upto: 0 });
        } catch (x) { error = "Crossref " + String((x as Error).message).slice(0, 80); await wait(1500); } // 다음 실행에서 다시 찾음
      });
      if (!out.length) { status = "partial"; break; }
      const { error: se } = await db.from("paper_ids").upsert(out); if (se) throw new Error("저장 실패: " + se.message);
      titles += out.length; found += rows.length;
      for (const t of [12, 13]) { const mine = rows.filter((r) => r.t === t); if (mine.length) { const hit = await openRows(mine, sum); if (hit.length) opened += (await db.rpc("pmc_save", { p_t: t, p_upto: 0, p_rows: hit })).data ?? 0; } }
    }
  } catch (e) { error = (e as Error).message; status = e instanceof Busy ? "partial" : "failed"; }
  await db.rpc("pmc_release");
  const result = { status, requested: requested + titles, found: opened + found, not_found: requested + titles - opened - found, changed: opened, failed: 0, api_calls: sum.api, error };
  if (log) await db.from("collect_logs").update({ ...result, samples: { job: "pmc", checked: requested, opened, titles, doi_found: found }, finished_at: new Date().toISOString() }).eq("id", log.id);
  return Response.json({ ...result, titles, doi_found: found }, { status: status === "failed" ? 502 : 200 });
});
