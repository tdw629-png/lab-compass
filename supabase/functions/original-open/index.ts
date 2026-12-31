// original-open: 주소를 이미 아는 공개 원문을 받는 즉시 브라우저로 흘려보냄 (GET ?id= 또는 ?kind=paper&q=DOI)
// - 주소는 DB(original_files, original_candidates)에 있는 것만 씀. 요청으로 주소를 받지 않음
// - 출판사가 막은 논문은 같은 논문이 PMC 공개 자료실에 있는지 찾아보고, 찾은 주소는 original_candidates에 남겨 다음부터 바로 엶
// - 파일은 저장하지 않음. 그래도 받지 못하면 404 → 사이트가 기존 방식(original-fetch)으로 찾음
// - 출판사가 자동 수신을 막으면 우회하지 않음. 이용량은 orig_open이 IP 해시로 셈(IP 원문은 남기지 않음)
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Ask, MAX, pdfStream, readAsk } from "./lib.ts";
import { pmcIds, pmcPdf } from "./pmc.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const UA = { "User-Agent": "Mozilla/5.0 (compatible; LabCompass/1.0; +https://labcompass-kr.github.io)", "Accept": "application/pdf,*/*;q=0.5" };
const SITE = "https://labcompass-kr.github.io";
async function hash(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("original-open|" + t)));
  return [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
type File = { url: string; source: string; size?: number | null };
const PMC = "https://pmc-oa-opendata.";
async function* sources(ask: Ask, known: File[]): AsyncGenerator<File> {
  yield* known;
  const q = ask.p_kind === "paper" ? ask.p_q!.toLowerCase() : "", num = /^pmid:(\d{1,9})$/.exec(q)?.[1];
  if ((!num && !/^10\.\d{4,9}\/\S+$/.test(q)) || known.some((f) => f.url.startsWith(PMC))) return;
  const id = [...(await pmcIds([num ?? q])).values()][0], hit = id && await pmcPdf(id, num ? null : q);
  if (!hit) return;
  const { error } = await db.from("original_candidates").upsert({ kind: "paper", ident: q, url: hit.url, source: "PubMed Central 공개 원문", oa_status: "pmc-open-access", license: hit.license, checked_at: new Date().toISOString() }, { ignoreDuplicates: true });
  if (error) console.warn("candidate save", error.message);
  yield { url: hit.url, source: "PubMed Central 공개 원문" };
}
Deno.serve(async (req) => {
  const headers: Record<string, string> = { "Access-Control-Allow-Origin": SITE, "Access-Control-Expose-Headers": "X-Source, X-File-Url, X-Size", Vary: "Origin", "X-Content-Type-Options": "nosniff" };
  const fail = (status: number, error: string) => Response.json({ error }, { status, headers: { ...headers, "Cache-Control": "no-store" } });
  if (req.method !== "GET") return fail(405, "GET만 지원해요");
  if (req.headers.get("origin") !== SITE) return fail(403, "이 주소에서는 사용할 수 없어요");
  const ask = readAsk(new URL(req.url)); if (!ask) return fail(400, "번호가 올바르지 않아요");
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim();
  const { data, error } = await db.rpc("orig_open", { ...ask, p_ip: await hash(ip) });
  if (error) { console.error("orig_open", error.message); return fail(502, "잠시 후 다시 시도해 주세요"); }
  if (data === null) return fail(429, "원문을 너무 많이 열었어요. 잠시 후 다시 시도해 주세요");
  try { for await (const f of sources(ask, data as File[])) {
    try {
      const wait = new AbortController(), timer = setTimeout(() => wait.abort(), 9000); // 응답이 시작될 때까지만 잼
      let r: Response, body: ReadableStream<Uint8Array> | null;
      try {
        r = await fetch(f.url, { redirect: "follow", headers: UA, signal: AbortSignal.any([wait.signal, req.signal]) });
        if (!r.ok || !r.body || Number(r.headers.get("content-length") || 0) > MAX) { await r.body?.cancel(); continue; }
        body = await pdfStream(r.body);
      } finally { clearTimeout(timer); }
      if (!body) continue;
      const size = f.size ?? (r.headers.get("content-encoding") ? null : r.headers.get("content-length"));
      return new Response(body, { headers: { ...headers, "Content-Type": "application/pdf", "Cache-Control": "private, max-age=86400", "X-Source": encodeURIComponent(f.source), "X-File-Url": encodeURIComponent(f.url), ...(size ? { "X-Size": String(size) } : {}) } });
    } catch (e) { console.warn("original-open", new URL(f.url).hostname, String(e).slice(0, 80)); }
  } } catch (e) { console.warn("original-open find", String(e).slice(0, 80)); }
  return fail(404, "바로 열 수 있는 원문이 없어요");
});
