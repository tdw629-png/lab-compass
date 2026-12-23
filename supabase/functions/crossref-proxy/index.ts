// crossref-proxy: Crossref 실제 논문 검색 + 초록 보충 (FR-05)
//   GET ?action=search&q=키워드[&author=저자][&from=2021][&until=2026]  → 검색 결과 (저장하지 않음)
//   GET ?action=abstract&paperId=...                                    → papers.doi로 초록 보충 (abstract가 비어 있을 때만)
import { adminClient, cleanText, corsHeaders, fetchWithRetry, FRIENDLY, isMeaningful, json, readParams, UpstreamError } from "../_shared/common.ts";

const CR = "https://api.crossref.org";
const db = adminClient();

function headers(): HeadersInit {
  const mailto = Deno.env.get("CROSSREF_MAILTO"); // 선택: polite pool용 연락 메일 (Secrets)
  return { "User-Agent": `LabCompass/0.1 (https://github.com/tdw629-png/lab-compass${mailto ? `; mailto:${mailto}` : ""})` };
}

// 논문으로 볼 수 있는 유형만 (심사평·결정 통지서 등 제외)
const TYPES = ["journal-article", "proceedings-article", "book-chapter", "posted-content", "dissertation"];

type CrItem = { DOI: string; title?: string[]; author?: { given?: string; family?: string }[]; issued?: { "date-parts"?: number[][] }; "container-title"?: string[]; abstract?: string; URL?: string; "is-referenced-by-count"?: number };

function toResult(i: CrItem) {
  return {
    doi: i.DOI,
    title: cleanText(i.title?.[0]) ?? "(제목 없음)",
    authors: (i.author ?? []).map((a) => [a.given, a.family].filter(Boolean).join(" ")).slice(0, 10),
    year: i.issued?.["date-parts"]?.[0]?.[0] ?? null,
    venue: cleanText(i["container-title"]?.[0]),
    citation_count: i["is-referenced-by-count"] ?? 0,
    abstract: cleanText(i.abstract),
    url: i.URL ?? `https://doi.org/${i.DOI}`,
    source: "crossref",
  };
}

async function search(p: Record<string, string>) {
  const qs = new URLSearchParams({ query: p.q.trim().slice(0, 200), rows: "20", select: "DOI,title,author,issued,container-title,abstract,URL,is-referenced-by-count" });
  if (isMeaningful(p.author)) qs.set("query.author", p.author.trim().slice(0, 100));
  const filters: string[] = TYPES.map((t) => `type:${t}`);
  if (/^\d{4}$/.test(p.from ?? "")) filters.push(`from-pub-date:${p.from}`);
  if (/^\d{4}$/.test(p.until ?? "")) filters.push(`until-pub-date:${p.until}`);
  if (p.from && p.until && Number(p.from) > Number(p.until)) return json({ ok: false, error: "bad_range", message: "시작 연도가 종료 연도보다 늦어요" }, 400);
  if (filters.length) qs.set("filter", filters.join(","));
  try {
    const res = await fetchWithRetry(`${CR}/works?${qs}`, { headers: headers() });
    const items = ((await res.json()) as { message?: { items?: CrItem[] } }).message?.items ?? [];
    const results = items.map(toResult);
    return json({ ok: true, source: "crossref", fallback: false, count: results.length, message: results.length ? undefined : "검색 결과가 없어요", results });
  } catch (e) {
    return json({ ok: false, error: e instanceof UpstreamError ? e.code : "upstream_error", message: FRIENDLY, fallback: true, results: [] });
  }
}

async function fillAbstract(paperId: string) {
  const { data: paper } = await db.from("papers").select("paper_id, doi, abstract").eq("paper_id", paperId).maybeSingle();
  if (!paper) return json({ ok: false, error: "not_found", message: "저장된 논문이 없어요" }, 404);
  if (paper.abstract) return json({ ok: true, source: "cache", abstract: paper.abstract });
  if (!paper.doi) return json({ ok: false, error: "no_doi", message: "DOI가 없어 초록을 보충할 수 없어요" }, 404);
  try {
    const res = await fetchWithRetry(`${CR}/works/${encodeURIComponent(paper.doi)}`, { headers: headers() });
    const item = ((await res.json()) as { message: CrItem }).message;
    const abstract = cleanText(item.abstract);
    if (!abstract) return json({ ok: false, error: "no_abstract", message: "Crossref에도 초록이 없어요. 원문 링크에서 확인해 주세요" }, 404);
    const { error } = await db.from("papers").update({ abstract, abstract_source: "crossref" }).eq("paper_id", paperId);
    if (error) console.error("papers abstract save", paperId, error.message); // 저장하지 못해도 찾은 초록은 돌려줌
    return json({ ok: true, source: "crossref", saved: !error, abstract });
  } catch (e) {
    return json({ ok: false, error: e instanceof UpstreamError ? e.code : "upstream_error", message: FRIENDLY, fallback: true });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const p = await readParams(req);
  const action = p.action ?? "search";
  if (action === "search") {
    if (!isMeaningful(p.q)) return json({ ok: false, error: "empty_input", message: "검색할 키워드를 입력해 주세요" }, 400);
    return await search(p);
  }
  if (action === "abstract") {
    if (!isMeaningful(p.paperId)) return json({ ok: false, error: "empty_input", message: "논문을 먼저 선택해 주세요" }, 400);
    return await fillAbstract(p.paperId.trim());
  }
  return json({ ok: false, error: "unknown_action", message: "action은 search 또는 abstract만 사용할 수 있어요" }, 400);
});
