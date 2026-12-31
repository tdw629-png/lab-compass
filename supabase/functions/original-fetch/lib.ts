// 공개 원문 찾기 공용 코드. original-fetch/lib.ts, collect-pmc/lib.ts, original-open/pmc.ts는 첫 줄을 빼고 항상 같아야 함
export const UA = { "User-Agent": "Mozilla/5.0 (compatible; LabCompass/1.0; +https://labcompass-kr.github.io)", "Accept": "application/json, text/html, application/pdf;q=0.9" };
export class Busy extends Error {}
export const norm = (t: unknown) => String(t ?? "").replace(/<[^>]*>/g, "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** 제목이 같은 논문인지. 짧은 제목은 우연히 겹칠 수 있어 받지 않음 */
export function sameTitle(a: unknown, b: unknown): boolean {
  const x = norm(a), y = norm(b), min = /[가-힣]/.test(x) ? 12 : 25;
  if (x.length < min || y.length < min) return false;
  return x === y || (Math.min(x.length, y.length) >= 60 && (x.startsWith(y) || y.startsWith(x))); // 부제가 빠진 경우
}
export const near = (a: unknown, b: unknown) => Number.isInteger(a) && Number.isInteger(b) && Math.abs(Number(a) - Number(b)) <= 1;
/** 사이트 안에서 보여 줘도 되는 이용 허락(CC 라이선스, 공공 영역) */
export const okLicense = (l: unknown) => /^(CC0|CC[ -]BY|public domain)/i.test(String(l ?? "").trim());

async function getJson(url: string, ms = 15000): Promise<any> {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (r.ok) return await r.json();
  await r.body?.cancel();
  if (r.status === 404 || r.status === 400) return null;
  throw new Busy("HTTP " + r.status + " " + new URL(url).hostname);
}
/** PMID나 DOI 여러 개를 PMC 번호로 바꿈(미국 국립의학도서관 ID Converter, 한 번에 200개까지) */
export async function pmcIds(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(), use = ids.filter((x) => !/[,\s]/.test(x));
  if (!use.length) return out;
  const o = await getJson("https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?format=json&tool=labcompass&ids=" + use.map(encodeURIComponent).join(","), 25000);
  for (const r of o?.records ?? []) if (/^PMC\d+$/.test(r.pmcid ?? "")) out.set(String(r["requested-id"]).toLowerCase(), r.pmcid);
  return out;
}
/** PMC 공개 자료실의 PDF 주소. 이용 허락이 분명하고 철회되지 않은 것만 */
export async function pmcPdf(pmcid: string, doi?: string | null): Promise<{ url: string; license: string } | null> {
  for (const v of [1, 2]) {
    const m = await getJson(`https://pmc-oa-opendata.s3.amazonaws.com/metadata/${pmcid}.${v}.json`).catch((e) => { if (/HTTP 403/.test(String(e))) return null; throw e; });
    if (!m) continue;
    if (m.is_retracted || !m.is_pmc_openaccess || !okLicense(m.license_code) || !m.pdf_url) return null;
    if (doi && m.doi && String(m.doi).toLowerCase() !== doi.toLowerCase()) return null;
    const k = /^s3:\/\/pmc-oa-opendata\/(PMC\d+\.\d+\/[\w.-]+\.pdf)/.exec(m.pdf_url)?.[1];
    return k ? { url: "https://pmc-oa-opendata.s3.amazonaws.com/" + k, license: String(m.license_code) } : null;
  }
  return null;
}
/** 제목과 연도로 DOI를 찾음. 제목이 정확히 같고 연도 차이가 1년 이내일 때만 받음 */
export async function findByTitle(title: string, year: number): Promise<{ doi: string; src: string } | null> {
  const o = await getJson("https://api.crossref.org/works?rows=5&select=DOI,title,subtitle,issued&query.bibliographic=" + encodeURIComponent(title.slice(0, 300)), 20000);
  const hit = new Set<string>();
  for (const w of o?.message?.items ?? []) {
    const t = w.title?.[0], s = w.subtitle?.[0];
    if ((sameTitle(t, title) || (s && sameTitle(t + " " + s, title))) && near(w.issued?.["date-parts"]?.[0]?.[0], year)) hit.add(String(w.DOI).toLowerCase());
  }
  const d = [...hit][0];
  return hit.size === 1 && /^10\.\d{4,9}\/\S+$/.test(d) && d.length <= 200 ? { doi: d, src: "title:crossref" } : null;
}
