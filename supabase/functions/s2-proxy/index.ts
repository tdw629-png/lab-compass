// s2-proxy: Semantic Scholar 호출 + DB 캐시 (FR-01, FR-02, FR-05)
//   GET ?action=search&q=교수 영문 이름        → 저자 후보 (professors upsert)
//   GET ?action=papers&authorId=...            → 저자별 논문 (papers, professor_papers upsert)
//   GET ?action=papers&authorId=...&refresh=1  → 캐시 무시하고 다시 불러오기
// 실패(10초 초과·429·오류) 시: DB에 저장된 데이터 → 없으면 예시 데이터(is_sample)로 대체
import { adminClient, corsHeaders, fetchWithRetry, FRIENDLY, isMeaningful, json, readParams, UpstreamError } from "../_shared/common.ts";

const S2 = "https://api.semanticscholar.org/graph/v1";
const CACHE_DAYS = 7;
const AUTHOR_FIELDS = "name,affiliations,homepage,paperCount,citationCount,hIndex";
const PAPER_FIELDS = "title,year,venue,citationCount,externalIds,url,abstract,fieldsOfStudy";

type S2Author = { authorId: string; name: string; affiliations?: string[]; homepage?: string; paperCount?: number; citationCount?: number; hIndex?: number };
type S2Paper = { paperId: string; title: string; year?: number; venue?: string; citationCount?: number; externalIds?: Record<string, string>; url?: string; abstract?: string; fieldsOfStudy?: string[] };

const db = adminClient();

function toProfessorRow(a: S2Author) {
  return {
    author_id: a.authorId,
    name: a.name,
    affiliation: a.affiliations?.join(", ") || null,
    homepage_url: a.homepage ?? null,
    paper_count: a.paperCount ?? 0,
    citation_count: a.citationCount ?? 0,
    h_index: a.hIndex ?? 0,
    source: "semantic_scholar",
    is_sample: false,
    fetched_at: new Date().toISOString(),
  };
}

function toPaperRow(p: S2Paper) {
  return {
    paper_id: p.paperId,
    title: p.title,
    year: p.year ?? null,
    venue: p.venue || null,
    citation_count: p.citationCount ?? 0,
    doi: p.externalIds?.DOI ?? null,
    url: p.url ?? null,
    abstract: p.abstract ?? null,
    abstract_source: p.abstract ? "semantic_scholar" : null,
    fields_of_study: p.fieldsOfStudy ?? null,
    source: "semantic_scholar",
    is_sample: false,
    fetched_at: new Date().toISOString(),
  };
}

async function search(q: string) {
  try {
    const res = await fetchWithRetry(`${S2}/author/search?query=${encodeURIComponent(q)}&limit=10&fields=${AUTHOR_FIELDS}`);
    const body = await res.json() as { data?: S2Author[] };
    const authors = body.data ?? [];
    if (authors.length) {
      const { error } = await db.from("professors").upsert(authors.map(toProfessorRow), { onConflict: "author_id" });
      if (error) console.error("professors upsert", error.message);
    }
    return json({ ok: true, source: "semantic_scholar", fallback: false, count: authors.length, authors: authors.map(toProfessorRow) });
  } catch (e) {
    const code = e instanceof UpstreamError ? e.code : "upstream_error";
    const { data } = await db.from("professors").select("*").ilike("name", `%${q}%`).limit(10);
    const rows = data?.length ? data : (await db.from("professors").select("*").eq("is_sample", true)).data ?? [];
    return json({ ok: false, error: code, message: FRIENDLY, fallback: true, source: data?.length ? "cache" : "sample", count: rows.length, authors: rows });
  }
}

async function cachedPapers(authorId: string) {
  const { data } = await db.from("professor_papers").select("papers(*)").eq("author_id", authorId);
  return (data ?? []).map((r: { papers: unknown }) => r.papers);
}

async function papers(authorId: string, refresh: boolean) {
  const { data: prof } = await db.from("professors").select("*").eq("author_id", authorId).maybeSingle();
  const fresh = prof && (prof.is_sample || Date.now() - new Date(prof.fetched_at).getTime() < CACHE_DAYS * 86_400_000);
  if (fresh && !refresh) {
    const rows = await cachedPapers(authorId);
    if (rows.length || prof.is_sample) return json({ ok: true, source: prof.is_sample ? "sample" : "cache", fallback: false, professor: prof, count: rows.length, papers: rows });
  }
  try {
    // 저자 정보는 검색 때 이미 저장돼 있으면 다시 부르지 않음 → 호출 1번으로 줄여 호출 한도 절약
    let author: S2Author;
    if (prof && !prof.is_sample) {
      author = { authorId: prof.author_id, name: prof.name, affiliations: prof.affiliation ? [prof.affiliation] : [], homepage: prof.homepage_url ?? undefined, paperCount: prof.paper_count, citationCount: prof.citation_count, hIndex: prof.h_index };
    } else {
      author = await (await fetchWithRetry(`${S2}/author/${encodeURIComponent(authorId)}?fields=${AUTHOR_FIELDS}`)).json() as S2Author;
    }
    const pRes = await fetchWithRetry(`${S2}/author/${encodeURIComponent(authorId)}/papers?limit=100&fields=${PAPER_FIELDS}`);
    const list = ((await pRes.json()) as { data?: S2Paper[] }).data ?? [];
    const profRow = toProfessorRow(author);
    const paperRows = list.filter((p) => p.paperId && p.title).map(toPaperRow);
    let e1 = (await db.from("professors").upsert(profRow, { onConflict: "author_id" })).error;
    if (!e1 && paperRows.length) e1 = (await db.from("papers").upsert(paperRows, { onConflict: "paper_id" })).error;
    if (!e1 && paperRows.length) e1 = (await db.from("professor_papers").upsert(
      paperRows.map((p) => ({ author_id: authorId, paper_id: p.paper_id })), { onConflict: "author_id,paper_id", ignoreDuplicates: true })).error;
    if (e1) console.error("upsert", e1.message);
    return json({ ok: true, source: "semantic_scholar", fallback: false, professor: profRow, count: paperRows.length, papers: paperRows });
  } catch (e) {
    const code = e instanceof UpstreamError ? e.code : "upstream_error";
    if (prof) {
      const rows = await cachedPapers(authorId);
      return json({ ok: false, error: code, message: FRIENDLY, fallback: true, source: "cache", professor: prof, count: rows.length, papers: rows });
    }
    const { data: sample } = await db.from("professors").select("*").eq("is_sample", true);
    return json({ ok: false, error: code, message: FRIENDLY, fallback: true, source: "sample", professor: null, sample_professors: sample ?? [], papers: [] });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const p = await readParams(req);
  const action = p.action ?? "search";
  if (action === "search") {
    if (!isMeaningful(p.q)) return json({ ok: false, error: "empty_input", message: "교수 이름이나 키워드를 입력해 주세요" }, 400);
    return await search(p.q.trim().slice(0, 100));
  }
  if (action === "papers") {
    if (!isMeaningful(p.authorId)) return json({ ok: false, error: "empty_input", message: "교수를 먼저 선택해 주세요" }, 400);
    return await papers(p.authorId.trim(), p.refresh === "1");
  }
  return json({ ok: false, error: "unknown_action", message: "action은 search 또는 papers만 사용할 수 있어요" }, 400);
});
