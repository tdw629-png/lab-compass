// 랩나침반 데이터 API — 화면은 이 함수들만 호출하면 됨
// - 숫자(논문 수·특허 수·과제 수)는 DB 함수 professor_stats로 계산 (AI가 숫자를 만들지 않음)
// - 외부 API는 Edge Function(s2-proxy, crossref-proxy, ai-read)만 거침
// - 모든 함수는 실패해도 throw하지 않고 { ok:false, message } 를 돌려줘 화면이 멈추지 않게 함
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
export type Professor = Tables["professors"]["Row"];
export type Paper = Tables["papers"]["Row"];
export type Patent = Tables["patents"]["Row"];
export type Project = Tables["projects"]["Row"];
export type ProfessorStats = Database["public"]["Functions"]["professor_stats"]["Returns"][number];

export type Result<T> = { ok: true; data: T; source?: string } | { ok: false; message: string; data?: T; source?: string };

const FRIENDLY = "지금은 데이터를 불러올 수 없어요. 잠시 후 다시 시도해 주세요";
const TIMEOUT_MS = 10_000;

// ---------- 기간 ----------
export type PeriodKey = "1y" | "3y" | "5y" | "all" | "custom";
export function periodToYears(key: PeriodKey, custom?: { from: number; to: number }, now = new Date().getFullYear()) {
  switch (key) {
    case "1y": return { from: now, to: now };
    case "3y": return { from: now - 2, to: now };
    case "5y": return { from: now - 4, to: now };
    case "all": return { from: 1900, to: now };
    case "custom": {
      const from = custom?.from ?? now - 4, to = custom?.to ?? now;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

// ---------- Edge Function 호출 (10초 제한) ----------
async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T & { ok: boolean; message?: string }> {
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), TIMEOUT_MS + 1000));
  try {
    const { data, error } = await Promise.race([supabase.functions.invoke(name, { body }), timeout]);
    if (error) {
      // 함수가 4xx로 돌려준 안내 문구(빈 입력 등)를 그대로 사용
      const ctx = (error as { context?: Response }).context;
      const parsed = ctx ? await ctx.json().catch(() => null) : null;
      return (parsed ?? { ok: false, message: FRIENDLY }) as T & { ok: boolean; message?: string };
    }
    return data as T & { ok: boolean; message?: string };
  } catch {
    return { ok: false, message: FRIENDLY } as T & { ok: boolean; message?: string };
  }
}

// ---------- 교수 검색·상세 (FR-01) ----------
export async function searchProfessors(q: string): Promise<Result<Professor[]>> {
  if (!/[\p{L}\p{N}]/u.test(q.trim())) return { ok: false, message: "교수 이름이나 키워드를 입력해 주세요", data: [] };
  const r = await invoke<{ authors?: Professor[]; source?: string }>("s2-proxy", { action: "search", q });
  return r.ok ? { ok: true, data: r.authors ?? [], source: r.source } : { ok: false, message: r.message ?? FRIENDLY, data: r.authors ?? [], source: r.source };
}

export async function loadProfessorPapers(authorId: string, refresh = false): Promise<Result<{ professor: Professor | null; papers: Paper[] }>> {
  const r = await invoke<{ professor?: Professor; papers?: Paper[]; source?: string }>("s2-proxy", { action: "papers", authorId, refresh: refresh ? "1" : "0" });
  const data = { professor: r.professor ?? null, papers: r.papers ?? [] };
  return r.ok ? { ok: true, data, source: r.source } : { ok: false, message: r.message ?? FRIENDLY, data, source: r.source };
}

export async function getPatents(authorId: string): Promise<Result<Patent[]>> {
  const { data, error } = await supabase.from("patents").select("*").eq("author_id", authorId).order("application_date", { ascending: false });
  return error ? { ok: false, message: FRIENDLY, data: [] } : { ok: true, data: data ?? [] };
}

export async function getProjects(authorId: string): Promise<Result<Project[]>> {
  const { data, error } = await supabase.from("projects").select("*").eq("author_id", authorId).order("end_date", { ascending: false });
  return error ? { ok: false, message: FRIENDLY, data: [] } : { ok: true, data: data ?? [] };
}

export async function getPapersByYear(authorId: string): Promise<Result<{ year: number; count: number }[]>> {
  const { data, error } = await supabase.from("professor_papers_by_year").select("year, paper_count").eq("author_id", authorId).order("year");
  if (error) return { ok: false, message: FRIENDLY, data: [] };
  type Row = { year: number | null; paper_count: number | null };
  return { ok: true, data: ((data ?? []) as Row[]).filter((r) => r.year != null).map((r) => ({ year: r.year as number, count: Number(r.paper_count ?? 0) })) };
}

// ---------- 기간별 실적·비교 (FR-02) ----------
export async function getStats(authorIds: string[], period: { from: number; to: number }): Promise<Result<ProfessorStats[]>> {
  if (!authorIds.length) return { ok: true, data: [] };
  const { data, error } = await supabase.rpc("professor_stats", { p_author_ids: authorIds, p_from_year: period.from, p_to_year: period.to });
  return error ? { ok: false, message: FRIENDLY, data: [] } : { ok: true, data: data ?? [] };
}

// 항목별 최고값 강조용
export function bestBy<K extends keyof ProfessorStats>(rows: ProfessorStats[], key: K): string[] {
  const max = Math.max(...rows.map((r) => Number(r[key] ?? 0)));
  return max > 0 ? rows.filter((r) => Number(r[key] ?? 0) === max).map((r) => r.author_id) : [];
}

// ---------- Crossref 실제 논문 검색 (FR-05) ----------
export type CrossrefResult = { doi: string; title: string; authors: string[]; year: number | null; venue: string | null; citation_count: number; abstract: string | null; url: string; source: "crossref" };
export async function searchCrossref(q: string, opts: { author?: string; from?: number; to?: number } = {}): Promise<Result<CrossrefResult[]>> {
  if (!/[\p{L}\p{N}]/u.test(q.trim())) return { ok: false, message: "검색할 키워드를 입력해 주세요", data: [] };
  const r = await invoke<{ results?: CrossrefResult[] }>("crossref-proxy", { action: "search", q, author: opts.author, from: opts.from, until: opts.to });
  return r.ok ? { ok: true, data: r.results ?? [] } : { ok: false, message: r.message ?? FRIENDLY, data: [] };
}

// ---------- 자료 읽기 AI (FR-03, FR-04) ----------
export type AiKind = "summary" | "translation" | "prerequisites" | "glossary";
export async function getAiResult(paperId: string, kind: AiKind): Promise<Result<unknown>> {
  const r = await invoke<{ content?: unknown; source?: string }>("ai-read", { paperId, kind });
  return r.ok ? { ok: true, data: r.content, source: r.source } : { ok: false, message: r.message ?? "AI 답변을 지금 만들 수 없어요" };
}

export type AiAnswer = { found: boolean; answer: string; evidence: { sentence: number; label: string; text: string }[] };
export async function askPaper(paperId: string, question: string): Promise<Result<AiAnswer>> {
  if (!/[\p{L}\p{N}]/u.test(question.trim())) return { ok: false, message: "질문을 입력해 주세요" };
  const r = await invoke<AiAnswer>("ai-read", { paperId, kind: "ask", question });
  return r.ok ? { ok: true, data: { found: r.found, answer: r.answer, evidence: r.evidence ?? [] } } : { ok: false, message: r.message ?? "AI 답변을 지금 만들 수 없어요" };
}

// ---------- 출처 배지 ----------
export function sourceBadge(source: string | null | undefined): { label: string; tone: "real" | "sample" } {
  switch (source) {
    case "semantic_scholar": return { label: "Semantic Scholar", tone: "real" };
    case "crossref": return { label: "Crossref", tone: "real" };
    case "kipris": return { label: "KIPRIS", tone: "real" };
    case "ntis": return { label: "NTIS", tone: "real" };
    default: return { label: "예시 데이터", tone: "sample" };
  }
}
