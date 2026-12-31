// rag-search의 핵심 코드. 서버 함수(index.ts)와 명령줄 도구(rag/search/cli.ts)가 함께 씀. 외부 패키지 없음
// 모델과 차원은 여기 한 곳에서만 정함. 바꾸면 DB의 vector(768)도 새 마이그레이션으로 바꾸고 전체를 다시 임베딩해야 함
export const MODEL = "gemini-embedding-2";
export const DIM = 768;
export const TOP = 3;
export const MIN_SCORE = 0.65; // 이보다 낮으면 관련 없음으로 봄. 2026-12-31 실측: 관련 질문 최저 0.706, 무관한 질문 최고 0.591
export const MAX_CHUNK = 700;
export const MAX_QUESTION = 300;
const BATCH = 50;

export type Access = "public" | "admin";
export type Source = { file: string; evidence?: string };
export type Chunk = { id: string; doc_id: string; doc_title: string; section: string; content: string; embedding_text: string; access: Access; status: string; version: string; sources: Source[] };
export type Hit = Omit<Chunk, "embedding_text" | "access"> & { score: number };
export type Store = { match(vector: number[], access: Access[], min: number, top: number): Promise<Hit[]>; size(): Promise<number> };

const MESSAGE: Record<string, [number, string]> = {
  empty_question: [400, "질문을 입력해 주세요"],
  question_too_long: [400, `질문은 ${MAX_QUESTION}자까지 입력할 수 있어요`],
  no_results: [404, "관련 문서를 찾지 못했어요. 다른 표현으로 질문해 주세요"],
  bad_knowledge: [500, "지식베이스 형식이 올바르지 않아요"],
  not_configured: [503, "임베딩 키가 서버 환경변수에 없어요"],
  index_empty: [503, "검색할 문서가 아직 준비되지 않았어요"],
  model_mismatch: [500, "저장된 벡터의 모델이나 차원이 지금 설정과 달라요. 다시 임베딩해 주세요"],
  embedding_failed: [502, "질문을 처리하지 못했어요. 잠시 후 다시 시도해 주세요"],
};
export class RagError extends Error {
  code: string; status: number; detail: string;
  constructor(code: string, detail = "") {
    super(MESSAGE[code]?.[1] ?? code);
    this.name = "RagError"; this.code = code; this.status = MESSAGE[code]?.[0] ?? 500; this.detail = detail;
  }
}

/* ---- 1. 청크 분할 ---- */
// 문단 → 문장 → 글자 순서로 나눠 어떤 글도 max자를 넘지 않게 함
export function splitText(text: string, max = MAX_CHUNK): string[] {
  const out: string[] = []; let cur = "";
  const push = (piece: string, gap: string) => {
    if (cur && cur.length + gap.length + piece.length > max) { out.push(cur); cur = piece; } else cur = cur ? cur + gap + piece : piece;
  };
  for (const para of text.trim().split(/\n{2,}/)) {
    if (para.length <= max) { push(para, "\n\n"); continue; }
    for (const s of para.split(/(?<=[.!?])\s+|\n/)) for (let i = 0; i < s.length; i += max) push(s.slice(i, i + max), " ");
  }
  if (cur.trim()) out.push(cur);
  return out;
}
// knowledge.json → 청크. 이미 나뉜 청크는 그대로 두고, 길이를 넘는 것만 더 나눔
export function toChunks(data: any): Chunk[] {
  if (!Array.isArray(data?.chunks) || !data.chunks.length) throw new RagError("bad_knowledge", "chunks가 비어 있음");
  const out: Chunk[] = [], ids = new Set<string>();
  for (const c of data.chunks) {
    if (!["id", "doc_id", "doc_title", "section", "text", "version"].every((k) => typeof c?.[k] === "string" && c[k].trim())) throw new RagError("bad_knowledge", `필수 값 없음: ${c?.id}`);
    if (!["public", "admin"].includes(c.access) || !["verified", "needs_confirmation"].includes(c.status) || !Array.isArray(c.sources)) throw new RagError("bad_knowledge", `access·status·sources 오류: ${c.id}`);
    const parts = splitText(c.text);
    parts.forEach((content, i) => {
      const id = parts.length > 1 ? `${c.id}.${i + 1}` : c.id;
      if (ids.has(id)) throw new RagError("bad_knowledge", `ID 중복: ${id}`);
      ids.add(id);
      const words = Array.isArray(c.keywords) && c.keywords.length ? `\n관련어: ${c.keywords.join(", ")}` : "";
      out.push({ id, doc_id: c.doc_id, doc_title: c.doc_title, section: c.section, content, embedding_text: `title: ${c.section} | text: ${content}${words}`, access: c.access, status: c.status, version: c.version, sources: c.sources });
    });
  }
  return out;
}

/* ---- 2. 임베딩 ---- */
// gemini-embedding-2는 task_type 대신 앞말로 용도를 구분함. 문서는 "title: … | text: …"(toChunks), 질문은 아래 형식
export const queryText = (q: string) => `task: search result | query: ${q}`;
export function checkVector(v: unknown): number[] {
  if (!Array.isArray(v) || v.length !== DIM || !v.every(Number.isFinite)) throw new RagError("model_mismatch", `차원 ${Array.isArray(v) ? v.length : "없음"}, 기대 ${DIM}`);
  return v as number[];
}
export type Embed = (texts: string[]) => Promise<number[][]>;
export function gemini(key: string | undefined, opt: { fetch?: typeof fetch; wait?: (ms: number) => Promise<unknown> } = {}): Embed {
  const call = opt.fetch ?? fetch, wait = opt.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  return async (texts) => {
    if (!key) throw new RagError("not_configured");
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const part = texts.slice(i, i + BATCH);
      for (let n = 0;; n++) {
        let why = "network", again = true;
        try {
          const res = await call(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents`, {
            method: "POST", signal: AbortSignal.timeout(15_000), headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ requests: part.map((text) => ({ model: `models/${MODEL}`, content: { parts: [{ text }] }, outputDimensionality: DIM })) }),
          });
          if (res.ok) {
            const got = (await res.json())?.embeddings;
            if (!Array.isArray(got) || got.length !== part.length) throw new RagError("embedding_failed", "응답 개수가 다름");
            out.push(...got.map((e: { values?: unknown }) => checkVector(e?.values))); break;
          }
          why = "http_" + res.status; again = res.status === 429 || res.status >= 500; await res.body?.cancel();
        } catch (e) { if (e instanceof RagError) throw e; }
        if (!again || n >= 2) throw new RagError("embedding_failed", why);
        await wait(1000 * 2 ** n);
      }
    }
    return out;
  };
}

/* ---- 3. 검색 ---- */
export function cosine(a: number[], b: number[]): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
// 로컬 벡터 검색. DB의 rag_match와 같은 규칙: 권한으로 먼저 거르고, 문서마다 가장 비슷한 청크 하나만 남김
export type LocalIndex = { model: string; dim: number; rows: (Chunk & { embedding: number[] })[] };
export function localStore(index: LocalIndex): Store {
  if (index?.model !== MODEL || index?.dim !== DIM || !Array.isArray(index.rows)) throw new RagError("model_mismatch", `${index?.model} ${index?.dim}`);
  index.rows.forEach((r) => checkVector(r.embedding));
  return {
    size: async () => index.rows.length,
    async match(vector, access, min, top) {
      const best = new Map<string, Hit>();
      for (const { embedding, embedding_text: _t, access: a, ...rest } of index.rows) {
        if (!access.includes(a)) continue;
        const score = cosine(vector, embedding), old = best.get(rest.doc_id);
        if (score >= min && (!old || score > old.score)) best.set(rest.doc_id, { ...rest, score });
      }
      return [...best.values()].sort((x, y) => y.score - x.score || x.id.localeCompare(y.id)).slice(0, top);
    },
  };
}
export function readQuestion(v: unknown): string {
  const q = String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!/[\p{L}\p{N}]/u.test(q)) throw new RagError("empty_question");
  if (q.length > MAX_QUESTION) throw new RagError("question_too_long");
  return q;
}
export type Result = { rank: number; doc_id: string; title: string; section: string; chunk_id: string; score: number; sources: string[]; version: string; status: string; text: string };
export async function search(question: unknown, o: { embed: Embed; store: Store; access?: Access[]; min?: number; top?: number }): Promise<Result[]> {
  const q = readQuestion(question);
  const [vector] = await o.embed([queryText(q)]);
  const hits = await o.store.match(checkVector(vector), o.access ?? ["public"], o.min ?? MIN_SCORE, o.top ?? TOP);
  if (!hits.length) throw new RagError(await o.store.size() ? "no_results" : "index_empty");
  return hits.map((h, i) => ({ rank: i + 1, doc_id: h.doc_id, title: h.doc_title, section: h.section, chunk_id: h.id, score: Math.round(h.score * 1e4) / 1e4, sources: [...new Set(h.sources.map((s) => s.file))], version: h.version, status: h.status, text: h.content }));
}
