// 원문 보기용: 등록된 원본 파일(original_files)만 받아 해시를 확인한 뒤 base64 조각으로 original_cache에 담는다.
// 호출: DB 함수 request_original()이 pg_net으로 부름(x-fetch-secret). 파일 목록 적재는 loader 토큰으로만.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { findByTitle, pmcIds, pmcPdf, UA } from "./lib.ts";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
async function sha256hex(b: ArrayBuffer | Uint8Array) { const d = await crypto.subtle.digest("SHA-256", b); return Array.from(new Uint8Array(d), (n) => n.toString(16).padStart(2, "0")).join(""); }
async function note(id: string, n: string, s: number | null = null) { await db.from("enrich_log").upsert({ kind: "original", target: id, note: n, http_status: s, checked_at: new Date().toISOString() }); }
const CHUNK = 600_000; // base64 글자 수
// 공개 원문 후보 주소 찾기. 받는 곳은 아래 출처가 돌려준 주소로만 한정한다.
type Cand = { url: string; source: string; oa?: string; license?: string };
// 연결이 끊기거나 붐벼서 못 받은 적이 있으면 net.shaky. 이때는 "원문 없음"(7일)이 아니라 "실패"(10분)로 남겨 곧 다시 찾게 함
type Net = { shaky: boolean };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function twice<T>(run: () => Promise<T>): Promise<T> { try { return await run(); } catch { await pause(800); return await run(); } }
// 출처를 하나씩 확인하며 주소를 돌려줌. 앞에서 받지 못하면 다음 출처로 넘어감
async function* candidates(kind: string, ident: string, net: Net): AsyncGenerator<Cand> {
  const { data } = await db.from("original_candidates").select("url,source,oa_status,license").eq("kind", kind).eq("ident", ident).limit(5);
  const pre: Cand[] = (data || []).map((c) => ({ url: c.url, source: c.source || "공개 원문", oa: c.oa_status || "oa", license: c.license || "" }));
  const s3 = (c: Cand) => c.url.startsWith("https://pmc-oa-opendata.");
  yield* pre.filter(s3);
  if (kind === "paper" && !ident.startsWith("key:")) {
    const isPmid = ident.startsWith("pmid:"), num = isPmid ? ident.slice(5) : ident;
    // PMC 공개 자료실이 가장 빠르고 막히지 않음
    if (!pre.some(s3)) try {
      const pmc = [...(await twice(() => pmcIds([num]))).values()][0], hit = pmc && await twice(() => pmcPdf(pmc, isPmid ? null : ident));
      if (hit) yield { url: hit.url, source: "PubMed Central 공개 원문", oa: "pmc-open-access", license: hit.license };
    } catch (e) { net.shaky = true; console.warn("pmc", String(e).slice(0, 80)); }
    yield* pre.filter((c) => !s3(c));
    try {
      const q = isPmid ? "EXT_ID:" + num + " AND SRC:MED" : 'DOI:"' + num + '"';
      const r = await fetch("https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=3&query=" + encodeURIComponent(q), { headers: UA, signal: AbortSignal.timeout(12000) });
      if (r.ok) { const o = await r.json(); for (const x of o.resultList?.result || []) if (x.pmcid && x.isOpenAccess === "Y") yield { url: "https://europepmc.org/articles/" + x.pmcid + "?pdf=render", source: "Europe PMC 공개 원문", oa: "pmc-open-access", license: "" }; }
      else { net.shaky = true; await r.body?.cancel(); }
    } catch { net.shaky = true; }
    try {
      const r = await fetch("https://api.openalex.org/works/" + encodeURIComponent(isPmid ? "pmid:" + num : "doi:" + num) + "?select=id,open_access,best_oa_location,locations", { headers: UA, signal: AbortSignal.timeout(12000) });
      if (r.ok) {
        const w = await r.json();
        // 공개(OA)로 표시된 위치의 PDF만 받는다
        if (w.open_access?.is_oa) for (const x of [w.best_oa_location, ...(w.locations || [])]) if (x?.is_oa && x?.pdf_url && /^https?:\/\//.test(x.pdf_url)) yield { url: x.pdf_url, source: "OpenAlex 공개 원문", oa: w.open_access?.oa_status || "oa", license: x.license || "" };
      } else await r.body?.cancel();
    } catch { /* 없음 */ }
  } else yield* pre.filter((c) => !s3(c));
  if (kind === "patent" && !pre.length) {
    try {
      const r = await fetch("https://patents.google.com/patent/" + ident + "/ko", { headers: UA, signal: AbortSignal.timeout(15000) });
      if (r.ok) { const h = await r.text(); const m = /https:\/\/patentimages\.storage\.googleapis\.com\/[^"'\s<>]+?\.pdf/i.exec(h); if (m) yield { url: m[0], source: "Google Patents 공보", oa: "public-document", license: "" }; }
      else { await r.body?.cancel(); if (r.status === 429) throw new Error("429"); }
    } catch (e) { if (String(e).includes("429")) throw e; }
  }
}
// DOI가 없는 교수 연결 논문: 제목과 연도로 DOI를 찾아 paper_ids에 남김. 다음 요청부터 그 DOI로 원문을 찾음
async function identify(paperId: string): Promise<boolean> {
  const { data: p } = await db.from("papers").select("title,year").eq("paper_id", paperId).maybeSingle();
  const hit = p?.title && p.year ? await findByTitle(p.title, p.year) : null;
  const { error } = await db.from("paper_ids").upsert({ paper_id: paperId, doi: hit?.doi ?? null, src: hit?.src ?? "title:none", checked_at: new Date().toISOString() });
  if (error) throw error;
  return !!hit;
}
async function getPdf(url: string, net: Net) {
  const r = await fetch(url, { redirect: "follow", headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) { if (r.status === 429 || r.status >= 500) net.shaky = true; await r.body?.cancel(); return null; }
  const len = +(r.headers.get("content-length") || 0); if (len > 25_000_000) { await r.body?.cancel(); return null; }
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.byteLength > 25_000_000 || new TextDecoder().decode(buf.slice(0, 5)) !== "%PDF-") return null;
  return buf;
}
async function store(id: string, buf: Uint8Array) {
  const b64 = encodeBase64(buf), total = Math.ceil(b64.length / CHUNK), now = new Date().toISOString();
  await db.from("original_cache").delete().eq("id", id);
  for (let i = 0; i < total; i += 4) {
    const rows = []; for (let k = i; k < Math.min(total, i + 4); k++) rows.push({ id, chunk_no: k, total, b64: b64.slice(k * CHUNK, (k + 1) * CHUNK), created_at: now, accessed_at: now });
    const { error } = await db.from("original_cache").insert(rows); if (error) throw error;
  }
  return total;
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const b = await req.json().catch(() => ({}));
  if (Array.isArray(b.load)) {
    const tok = req.headers.get("x-loader-token") || "";
    const { data: t } = await db.from("loader_tokens").select("expires_at").eq("token_sha256", await sha256hex(new TextEncoder().encode(tok))).maybeSingle();
    if (tok.length < 32 || !t || new Date(t.expires_at) < new Date()) return json({ ok: false, error: "auth" }, 401);
    const { error } = await db.from("original_files").upsert(b.load);
    return error ? json({ ok: false, error: error.message }, 500) : json({ ok: true, n: b.load.length });
  }
  const { data: sec } = await db.from("app_secrets").select("value").eq("name", "original_fetch").maybeSingle();
  if (!sec || req.headers.get("x-fetch-secret") !== sec.value) return json({ ok: false, error: "auth" }, 401);
  const id = String(b.id || "");
  if (b.resolve && /^r[0-9a-f]{25}$/.test(id)) {
    const kind = String(b.resolve.kind || ""), ident = String(b.resolve.ident || "");
    const { data: known } = await db.from("original_files").select("*").eq("id", id).maybeSingle();
    try {
      const key = /^key:(1[23]-\d{1,7})$/.exec(ident)?.[1];
      if (key && !known && !(await db.from("original_candidates").select("ident").eq("kind", kind).eq("ident", ident).limit(1)).data?.length) {
        const found = await identify(key); await note(id, "notfound");
        return json({ ok: found, step: "identify" });
      }
      const started = Date.now(), seen = new Set<string>(), net: Net = { shaky: false };
      const list = async function* () { if (known) yield { url: known.url, source: known.source || "", oa: known.oa_status || "", license: known.license || "" } as Cand; yield* candidates(kind, ident, net); };
      for await (const c of list()) {
        if (seen.has(c.url)) continue; seen.add(c.url);
        if (seen.size > 6 || Date.now() - started > 80000) break;
        const buf = await getPdf(c.url, net).catch(async () => { await pause(800); return await getPdf(c.url, net); }).catch(() => { net.shaky = true; return null; }); if (!buf) continue;
        const { error: saveError } = !known || known.url !== c.url ? await db.from("original_files").upsert({ id, url: c.url, size: buf.byteLength, sha256: await sha256hex(buf), ext: "pdf", kind, ident, source: c.source, oa_status: c.oa || null, license: c.license || null, found_at: new Date().toISOString() })
          : Number(known.size) !== buf.byteLength ? await db.from("original_files").update({ size: buf.byteLength, sha256: await sha256hex(buf) }).eq("id", id) : { error: null };
        // 파일 정보를 저장하지 못해도 받은 원문은 보여 주고, 원인은 기록으로 남김
        if (saveError) console.error("original_files save", id, saveError.message);
        const total = await store(id, buf); await note(id, "ready", 200);
        return json({ ok: true, total, source: c.source, saved: !saveError });
      }
      await note(id, net.shaky ? "failed" : "notfound"); return json({ ok: false, error: net.shaky ? "source unavailable" : "no open copy" });
    } catch (e) { await note(id, "failed"); return json({ ok: false, error: String(e).slice(0, 200) }); }
  }
  const { data: f } = await db.from("original_files").select("*").eq("id", id).maybeSingle();
  if (!f || f.size > 25_000_000) { await note(id, "failed"); return json({ ok: false, error: "unknown" }, 404); }
  try {
    const r = await fetch(f.url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (compatible; LabCompass/1.0)" }, signal: AbortSignal.timeout(70000) });
    if (!r.ok) { await note(id, "failed", r.status); return json({ ok: false, status: r.status }); }
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.byteLength !== Number(f.size) || (await sha256hex(buf)) !== f.sha256) { await note(id, "failed", r.status); return json({ ok: false, error: "mismatch" }); }
    const b64 = encodeBase64(buf), total = Math.ceil(b64.length / CHUNK), now = new Date().toISOString();
    await db.from("original_cache").delete().eq("id", id);
    for (let i = 0; i < total; i += 4) {
      const rows = []; for (let k = i; k < Math.min(total, i + 4); k++) rows.push({ id, chunk_no: k, total, b64: b64.slice(k * CHUNK, (k + 1) * CHUNK), created_at: now });
      const { error } = await db.from("original_cache").insert(rows); if (error) throw error;
    }
    await note(id, "ready", r.status);
    return json({ ok: true, total });
  } catch (e) { await note(id, "failed"); return json({ ok: false, error: String(e).slice(0, 200) }); }
});
