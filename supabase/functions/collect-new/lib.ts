// PubMed XML → 사이트의 PubMed 표(22~31번)와 같은 순서의 행
import { schoolsOf } from "./schools.ts";

export type Paper = { pmid: string; doi: string; journal: string; row: (string | number)[] };
const MON: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
const ent = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const text = (s = "") => ent(s.replace(/<[^>]+>/g, "")).replace(/[\s\u0000-\u001f]+/g, " ").trim();
const one = (x: string, tag: string) => x.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";
const all = (x: string, tag: string) => [...x.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);
const day = (d: string) => { const y = text(one(d, "Year")), m = text(one(d, "Month")), dd = text(one(d, "Day")); const mm = /^\d+$/.test(m) ? m.padStart(2, "0") : MON[m.toLowerCase()]; return /^\d{4}$/.test(y) && mm && dd ? `${y}-${mm}-${dd.padStart(2, "0")}` : ""; };

/** 국내 대학이 확인되지 않거나, 정오표·철회 공지처럼 논문이 아닌 기록은 건너뜀 */
export function parseArticles(xml: string): { papers: Paper[]; total: number } {
  const papers: Paper[] = [], list = xml.match(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/g) ?? [];
  for (const full of list) {
    const x = full.replace(/<ReferenceList>[\s\S]*<\/ReferenceList>/g, ""), art = one(x, "Article"), pmid = text(one(x, "PMID"));
    if (!/^\d{1,9}$/.test(pmid) || !art) continue;
    if (all(x, "PublicationType").some((t) => /^(Published Erratum|Retraction Notice|Retraction of Publication|Retracted Publication|Expression of Concern)$/i.test(text(t)))) continue;
    const title = text(one(art, "ArticleTitle")).replace(/^\[([\s\S]+)\]\.?$/, "$1") || text(one(art, "VernacularTitle")), journal = text(one(one(art, "Journal"), "Title"));
    if (title.length < 5 || !journal) continue;
    const by = new Map<string, string[]>();
    for (const a of all(one(art, "AuthorList"), "Author")) {
      const last = text(one(a, "LastName")), fore = text(one(a, "ForeName")) || text(one(a, "Initials")); if (!last) continue;
      const name = (fore ? `${last}, ${fore}` : last).replace(/[|>/]/g, " ");
      for (const s of new Set(all(a, "Affiliation").flatMap((f) => schoolsOf(text(f))))) by.set(s, [...(by.get(s) ?? []), name]);
    }
    if (!by.size) continue;
    const pub = one(one(art, "JournalIssue"), "PubDate"), med = text(one(pub, "MedlineDate")), adate = one(art, "ArticleDate");
    const year = Number(text(one(pub, "Year")) || med.match(/\d{4}/)?.[0] || text(one(adate, "Year"))); if (!(year >= 1985 && year <= 2100)) continue;
    const said = med || [one(pub, "Year"), one(pub, "Month"), one(pub, "Day")].map((v) => text(v)).filter(Boolean).join(" ");
    const ids = x.match(/<ArticleIdList>[\s\S]*?<\/ArticleIdList>/)?.[0] ?? "";
    const doi = ent(ids.match(/<ArticleId IdType="doi">([^<]+)</)?.[1] ?? art.match(/<ELocationID EIdType="doi"[^>]*>([^<]+)</)?.[1] ?? "").trim().toLowerCase();
    const grants = all(art, "Grant").map((g) => [text(one(g, "GrantID")), text(one(g, "Agency")), text(one(g, "Country"))]).filter((g) => /korea|nrf|한국/i.test(g[1] + g[2])).slice(0, 12).map((g) => `${g[0]}/${g[1]}/`).join(" / ");
    papers.push({ pmid, doi: /^10\.\d{4,9}\/\S+$/.test(doi) && doi.length <= 250 ? doi : "", journal,
      row: [[...by.keys()].join(" / "), String(year), title, [...by].map(([s, n]) => `${s} > ${n.join(", ")}`).join(" | "), journal, /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : "", day(adate) || day(pub), said, grants, "N" + pmid, pmid] });
  }
  return { papers, total: list.length };
}
export const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "/");
