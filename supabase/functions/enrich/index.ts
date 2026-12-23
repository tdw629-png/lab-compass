// 랩나침반 빈 자료 수집기 (사용자 승인 2026-12-18). loader_tokens의 만료 전 토큰이 있는 요청만 받는다.
// 원자료는 덮어쓰지 않고 lab_enrichment·paper_metrics·research_candidates·patent_status에 출처와 함께 기록한다.
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const UA = { "User-Agent": "Mozilla/5.0 (compatible; LabCompassBot/1.0; research directory)", "Accept-Language": "ko,en;q=0.8" };
async function sha256(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, "0")).join(""); }
async function authed(req: Request) {
  const tok = req.headers.get("x-loader-token") || ""; if (tok.length < 32) return false;
  const { data } = await db.from("loader_tokens").select("expires_at").eq("token_sha256", await sha256(tok)).maybeSingle();
  return !!data && new Date(data.expires_at) > new Date();
}
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>) {
  const out: R[] = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}
async function log(kind: string, target: string, http_status: number | null, note = "") {
  await db.from("enrich_log").upsert({ kind, target: target.slice(0, 1000), http_status, note: note.slice(0, 300), checked_at: new Date().toISOString() });
}

// ---------- 연구실 페이지 ----------
function decodeBody(buf: ArrayBuffer, ct: string) {
  let cs = /charset=([\w-]+)/i.exec(ct)?.[1];
  if (!cs) cs = /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(buf.slice(0, 4000)))?.[1];
  cs = (cs || "utf-8").toLowerCase();
  if (["ks_c_5601-1987", "cp949", "euc-kr", "x-windows-949"].includes(cs)) cs = "euc-kr";
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder().decode(buf); }
}
function lines(h: string) {
  h = h.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  h = h.replace(/<a[^>]+href=["']mailto:([^"'?]+)[^>]*>/gi, "\n$1\n");
  h = h.replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/dt|\/dd|\/td|\/th|\/span|\/strong|\/b|\/em|\/a|p|li|dt|dd|tr|h\d)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ");
  h = h.replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
  h = h.replace(/\s*(\[at\]|\(at\)|＠|\[@\])\s*/gi, "@").replace(/\s*(\[dot\]|\(dot\))\s*/gi, ".");
  return h.split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const TOPIC = /(연구\s*분야|연구\s*주제|연구\s*관심\s*분야|관심\s*분야|전공\s*분야|세부\s*전공|주요\s*연구\s*분야|Research\s*(?:Interests?|Areas?|Fields?|Topics?))\s*[:：\-]?\s*(.*)$/i;
const DEPT = /^(?:소속\s*(?:학과|학부)?|학과|학부|Department)\s*[:：]\s*(.{2,60})$/i;
const PERSON = /^[가-힣]{2,4}\s*(?:교수|부교수|조교수|명예교수|석좌교수|교수님)$/;
const DEPT_LABEL = /^(?:소속|학과|학부|소속\s*학과|소속\s*학부|Department|Affiliation)\s*[:：]?$/i;
const TOPIC_LABEL = /^(?:연구\s*분야|연구\s*주제|관심\s*분야|전공\s*분야|세부\s*전공|전공|Research\s*(?:Interests?|Areas?|Fields?))\s*[:：]?$/i;
function clean(s: string, n: number) { return s.replace(/^[\s:：\-·•]+/, "").replace(/\s+/g, " ").trim().slice(0, n); }
function extract(L: string[], all: string, name: string, others: string[]) {
  let idx = L.findIndex((l) => l.length <= 40 && l.includes(name));
  if (idx < 0) idx = L.findIndex((l) => l.includes(name) && l.length <= 120);
  if (idx < 0) return null;
  let end = Math.min(L.length, idx + 16);
  for (let j = idx + 1; j < end; j++) {
    const l = L[j];
    if (others.some((o) => o !== name && l.includes(o)) || (PERSON.test(l) && !l.includes(name))) { end = j; break; }
  }
  const win = L.slice(idx, end), out: Record<string, string> = {};
  const emails = [...new Set((win.join("\n").match(EMAIL) || []).map((e) => e.toLowerCase().replace(/\.$/, "")))].filter((e) => !/\.(png|jpe?g|gif|svg|webp)$/.test(e));
  if (emails.length === 1) {
    const occ = all.toLowerCase().split(emails[0]).length - 1;
    if (occ <= 2) out.email = emails[0];
  }
  for (let j = 0; j < win.length; j++) {
    const m = TOPIC.exec(win[j]);
    if (m && !out.research_topic) {
      let v = clean(m[2], 200);
      if (v.length < 2 && win[j + 1] && !TOPIC.test(win[j + 1]) && !EMAIL.test(win[j + 1])) v = clean(win[j + 1], 200);
      EMAIL.lastIndex = 0;
      if (v.length >= 2 && !/@|https?:/.test(v)) out.research_topic = v;
    }
    const d = DEPT.exec(win[j]);
    if (d && !out.department) out.department = clean(d[1], 60);
    const nx = win[j + 1] || "";
    if (!out.department && DEPT_LABEL.test(win[j]) && nx.length >= 2 && nx.length <= 60 && !EMAIL.test(nx) && !TOPIC_LABEL.test(nx)) out.department = clean(nx, 60);
    EMAIL.lastIndex = 0;
    if (!out.research_topic && TOPIC_LABEL.test(win[j]) && nx.length >= 2 && !/@|https?:/.test(nx) && !DEPT_LABEL.test(nx) && !TOPIC_LABEL.test(nx) && !/^(?:연구실|이메일|홈페이지|전화|E-?mail|Tel)/i.test(nx)) out.research_topic = clean(nx, 200);
  }
  return Object.keys(out).length ? out : null;
}
async function labsBatch(n: number, parts = 1, part = 0) {
  const { data: targets, error } = await db.rpc("enrich_lab_targets_p", { n, parts, part });
  if (error) throw error;
  let pages = 0, filled = 0; const keys: string[] = [];
  await pool(targets || [], 8, async (t: { u: string; labs: { key: string; name: string; t: boolean; e: boolean; d: boolean }[] }) => {
    try {
      const r = await fetch(t.u, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(12000) });
      const ct = r.headers.get("content-type") || "";
      if (!r.ok || !/html|text\/plain|^$/i.test(ct)) { await log("page", t.u, r.status, ct.slice(0, 80)); await r.body?.cancel(); return; }
      const buf = await r.arrayBuffer(); if (buf.byteLength > 6_000_000) { await log("page", t.u, r.status, "too big"); return; }
      const html = decodeBody(buf, ct), L = lines(html), all = L.join("\n"), names = t.labs.map((x) => x.name);
      const rows: Record<string, string>[] = [];
      for (const lab of t.labs) {
        const got = extract(L, all, lab.name, names); if (!got) continue;
        const want: Record<string, boolean> = { research_topic: lab.t, email: lab.e, department: lab.d };
        for (const [field, value] of Object.entries(got)) if (want[field]) rows.push({ lab_key: lab.key, field, value, source_url: t.u, method: "page-text" });
      }
      if (rows.length) { const { error: e } = await db.from("lab_enrichment").upsert(rows); if (e) { console.error("lab_enrichment save", e.message); return; } // 확인 기록을 남기지 않아 다음에 다시 시도함
        filled += rows.length; keys.push(...new Set(rows.map((x) => x.lab_key))); }
      pages++; await log("page", t.u, r.status, rows.length + " values");
    } catch (e) { await log("page", t.u, null, String(e)); }
  });
  if (keys.length) await db.rpc("apply_lab_enrichment", { keys: [...new Set(keys)] });
  return { targets: (targets || []).length, pages, filled, labs: new Set(keys).size };
}

// ---------- OpenAlex 인용 수 ----------
async function doiBatch(n: number) {
  const { data, error } = await db.rpc("enrich_doi_targets", { n }); if (error) throw error;
  const dois = (data || []).map((x: { doi: string }) => x.doi).filter((d: string) => d && !/[|,]/.test(d));
  let found = 0, limited = false, failed = 0;
  const groups: string[][] = []; for (let i = 0; i < dois.length; i += 50) groups.push(dois.slice(i, i + 50));
  await pool(groups, 1, async (g) => {
    if (limited) return;
    const url = "https://api.openalex.org/works?per-page=50&select=id,doi,title,cited_by_count&filter=doi:" + g.map(encodeURIComponent).join("|");
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await r.body?.cancel(); limited = true; return; }
      if (!r.ok) { for (const d of g) await log("doi", d, r.status); return; }
      const o = await r.json(); const rows = (o.results || []).map((w: any) => ({ doi: String(w.doi || "").replace(/^https?:\/\/doi\.org\//i, "").toLowerCase(), openalex_id: String(w.id || "").split("/").pop(), title: String(w.title || "").slice(0, 500), cited_by: w.cited_by_count ?? null }));
      if (rows.length) {
        const { error: e } = await db.from("paper_metrics").upsert(rows);
        if (e) { console.error("paper_metrics save", e.message); failed += rows.length; return; } // 확인 기록을 남기지 않아 다음에 다시 시도함
        found += rows.length;
      }
      const hit = new Set(rows.map((x: any) => x.doi));
      await db.from("enrich_log").upsert(g.map((d) => ({ kind: "doi", target: d, http_status: r.status, note: hit.has(d) ? "found" : "not in openalex", checked_at: new Date().toISOString() })));
    } catch (e) { for (const d of g) await log("doi", d, null, String(e)); }
  });
  return { dois: limited ? -1 : dois.length, found, limited, failed };
}

// ---------- 자료가 적은 학교의 연구자 (OpenAlex) ----------
async function authorsFor(univ: string) {
  try {
    const ir = await fetch("https://api.openalex.org/institutions?per-page=3&filter=country_code:KR&search=" + encodeURIComponent(univ.replace(/\(.*\)/, "")), { headers: UA, signal: AbortSignal.timeout(15000) });
    const inst = (await ir.json()).results?.[0];
    if (!inst) { await log("univ", univ, ir.status, "no institution"); return 0; }
    const id = String(inst.id).split("/").pop();
    const ar = await fetch(`https://api.openalex.org/authors?per-page=100&sort=works_count:desc&filter=last_known_institutions.id:${id},works_count:>2`, { headers: UA, signal: AbortSignal.timeout(20000) });
    const list = (await ar.json()).results || [];
    const rows = list.map((a: any) => ({ openalex_author_id: String(a.id).split("/").pop(), university: univ, name: String(a.display_name || "").slice(0, 120), orcid: a.orcid ? String(a.orcid).split("/").pop() : null, works_count: a.works_count ?? null, cited_by: a.cited_by_count ?? null, topics: (a.topics || []).slice(0, 3).map((t: any) => t.display_name).join(" / ").slice(0, 300), institution: String(inst.display_name || "").slice(0, 200) }));
    if (rows.length) { const { error: e } = await db.from("research_candidates").upsert(rows); if (e) throw new Error("save failed: " + e.message); }
    await log("univ", univ, ar.status, rows.length + " authors · " + inst.display_name);
    return rows.length;
  } catch (e) { await log("univ", univ, null, String(e)); return 0; }
}

// ---------- 특허 상태 (Google Patents) ----------
async function patentFor(id: string) {
  const u = `https://patents.google.com/patent/${id}/ko`;
  try {
    const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(15000) });
    if (r.status === 429) { await r.body?.cancel(); return -1; }
    if (!r.ok) { await log("patent", id, r.status); return 0; }
    const h = await r.text();
    const status = /itemprop="status"[^>]*>([^<]+)</i.exec(h)?.[1]?.trim() || /itemprop="legalStatusIfi"[^>]*>\s*<span[^>]*>([^<]+)</i.exec(h)?.[1]?.trim() || null;
    const events = [...h.matchAll(/<time itemprop="date"[^>]*>([^<]+)<\/time>[\s\S]{0,400}?itemprop="title"[^>]*>([^<]+)</gi)].slice(0, 12).map((m) => m[1] + " " + m[2].trim()).join(" | ");
    const { error: e } = await db.from("patent_status").upsert({ patent_id: id, status, events: events.slice(0, 2000), source_url: u });
    if (e) { console.error("patent_status save", id, e.message); return 0; } // 확인 기록을 남기지 않아 다음에 다시 시도함
    await log("patent", id, r.status, status || "no status");
    return status ? 1 : 0;
  } catch (e) { await log("patent", id, null, String(e)); return 0; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || !(await authed(req))) return json({ ok: false, error: "auth" }, 401);
  const b = await req.json().catch(() => ({}));
  try {
    if (b.mode === "debug") {
      const r = await fetch(b.url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(12000) });
      const ct = r.headers.get("content-type") || ""; const html = decodeBody(await r.arrayBuffer(), ct); const L = lines(html); const all = L.join("\n");
      const i = L.findIndex((l) => l.includes(b.name));
      return json({ ok: true, status: r.status, ct, n: L.length, found: i, around: i >= 0 ? L.slice(Math.max(0, i - 3), i + 14) : L.slice(0, 40), emails: [...new Set(all.match(EMAIL) || [])].slice(0, 10), got: extract(L, all, b.name, [b.name]) });
    }
    if (b.mode === "store_candidates") {
      const rows = (b.rows || []).filter((x: any) => x.kind === "paper" && /^(10\.\d{4,9}\/\S+|pmid:\d{1,9})$/.test(String(x.ident)) && /^https:\/\/pmc-oa-opendata\.s3\.amazonaws\.com\/PMC\d+\.\d+\/PMC\d+\.\d+\.pdf$/.test(String(x.url)))
        .map((x: any) => ({ kind: "paper", ident: String(x.ident).toLowerCase(), url: x.url, source: "PubMed Central 공개 원문", oa_status: "pmc-open-access", license: null, checked_at: new Date().toISOString() }));
      const uniq = new Map(rows.map((r: any) => [r.ident + "|" + r.url, r]));
      const { error } = await db.from("original_candidates").upsert([...uniq.values()]); if (error) throw error;
      return json({ ok: true, n: uniq.size });
    }
    if (b.mode === "store_rowids") {
      const rows = (b.rows || []).filter((x: any) => /^\d+-\d+$/.test(x.k)).map((x: any) => ({ row_key: x.k, doi: x.doi ? String(x.doi).toLowerCase().slice(0, 250) : null, pmid: /^\d{1,9}$/.test(String(x.pmid || "")) ? String(x.pmid) : null }));
      const { error } = await db.from("research_row_ids").upsert(rows); if (error) throw error;
      return json({ ok: true, n: rows.length });
    }
    if (b.mode === "oa_batch") {
      const dois = (b.dois || []).map((d: string) => String(d).toLowerCase()).filter((d: string) => /^10\.\d{4,9}\/\S+$/.test(d) && !/[|,]/.test(d)).slice(0, 50);
      if (!dois.length) return json({ ok: true, n: 0 });
      const url = "https://api.openalex.org/works?per-page=50&select=doi,open_access,best_oa_location,locations&filter=doi:" + dois.map(encodeURIComponent).join("|");
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000) });
      if (r.status === 429) { await r.body?.cancel(); return json({ ok: true, limited: true, n: 0 }); }
      if (!r.ok) { await r.body?.cancel(); return json({ ok: false, status: r.status }, 502); }
      const o = await r.json(); const now = new Date().toISOString(); const cands: any[] = []; const seen = new Map<string, string>();
      for (const w of o.results || []) {
        const d = String(w.doi || "").replace(/^https?:\/\/doi\.org\//i, "").toLowerCase(); if (!d) continue;
        let has = false;
        if (w.open_access?.is_oa) for (const x of [w.best_oa_location, ...(w.locations || [])]) if (x?.is_oa && x?.pdf_url && /^https?:\/\//.test(x.pdf_url)) { cands.push({ kind: "paper", ident: d, url: String(x.pdf_url).slice(0, 1000), source: "OpenAlex 공개 원문", oa_status: w.open_access?.oa_status || "oa", license: x.license || null, checked_at: now }); has = true; }
        seen.set(d, has ? "oa" : (w.open_access?.is_oa ? "oa-no-pdf" : "closed"));
      }
      const uniq = new Map(cands.map((c) => [c.ident + "|" + c.url, c]));
      if (uniq.size) { const { error } = await db.from("original_candidates").upsert([...uniq.values()]); if (error) throw error; }
      await db.from("enrich_log").upsert(dois.map((d: string) => ({ kind: "oa", target: d, http_status: 200, note: seen.get(d) || "not in openalex", checked_at: now })));
      return json({ ok: true, n: dois.length, oa: [...seen.values()].filter((v) => v === "oa").length });
    }
    if (b.mode === "store_fields") {
      if (b.index && typeof b.index === "object") {
        const rows = Object.entries(b.index).filter(([t, c]) => /^\d+$/.test(t) && +t >= 22 && +t <= 79 && typeof c === "string" && /^[a-p-]*$/.test(c as string))
          .map(([t, c]) => ({ table_no: +t, codes: c, majors: null, basis: (+t >= 32 && +t <= 37) || +t >= 72 ? "OpenAlex 분야·주제" : "PubMed 학술지명", updated_at: new Date().toISOString() }));
        const { error } = await db.from("research_field_index").upsert(rows); if (error) throw error;
        return json({ ok: true, tables: rows.length });
      }
      if (Array.isArray(b.labs)) {
        const rows = b.labs.filter((x: any) => /^\d+-\d+$/.test(x.lab_key) && /^[a-p-]$/.test(x.code)).map((x: any) => ({ lab_key: x.lab_key, code: x.code, grp: Number.isInteger(x.grp) ? x.grp : null }));
        const { error } = await db.from("lab_fields").upsert(rows); if (error) throw error;
        return json({ ok: true, labs: rows.length });
      }
      return json({ ok: false, error: "empty" }, 400);
    }
    if (b.mode === "labs") return json({ ok: true, ...(await labsBatch(Math.min(+b.n || 24, 60), +b.parts || 1, +b.part || 0)) });
    if (b.mode === "patents_auto") { const { data, error } = await db.rpc("enrich_patent_targets", { n: Math.min(+b.n || 30, 60), parts: +b.parts || 1, part: +b.part || 0 }); if (error) throw error; const ids = (data || []).map((x: { pid: string }) => x.pid).filter(Boolean); const r = await pool(ids, 2, patentFor); const lim = r.filter((x) => x < 0).length; return json({ ok: true, n: ids.length, limited: lim, withStatus: r.filter((x) => x > 0).length }); }
    if (b.mode === "doi") return json({ ok: true, ...(await doiBatch(Math.min(+b.n || 300, 600))) });
    if (b.mode === "authors") { const r = await pool((b.univs || []).slice(0, 8), 3, authorsFor); return json({ ok: true, authors: r.reduce((a: number, x: number) => a + x, 0) }); }
    if (b.mode === "patents") { const r = await pool((b.ids || []).slice(0, 40), 4, patentFor); return json({ ok: true, withStatus: r.reduce((a: number, x: number) => a + x, 0), n: r.length }); }
    return json({ ok: false, error: "mode" }, 400);
  } catch (e) { return json({ ok: false, error: String((e as any)?.message || e) }, 500); }
});
