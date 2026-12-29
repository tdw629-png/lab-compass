// Crossref 응답 검증(외부 의존성 없음 → 단위 테스트 대상)
export type Item = { DOI?: unknown; title?: unknown; "is-referenced-by-count"?: unknown; "updated-by"?: unknown };
export type Notice = { type: string; doi: string; date: string | null; source: string };
export type Saved = { d: string; f: true; c: number; t: string | null; k: Notice[] | null; r: boolean };

const DOI = /^10\.\d{4,9}\/\S+$/;
const RETRACT = new Set(["retraction", "withdrawal", "removal"]);

export function cleanDois(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((x) => String(x).trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").toLowerCase()).filter((d) => DOI.test(d) && !/[,|]/.test(d) && d.length <= 250))];
}

export function readNotices(v: unknown): Notice[] {
  const out = new Map<string, Notice>();
  for (const u of Array.isArray(v) ? v : []) {
    const type = String(u?.type ?? "").toLowerCase().replace(/[\s-]+/g, "_").slice(0, 40), doi = String(u?.DOI ?? "").toLowerCase().slice(0, 250);
    if (!type) continue;
    const p = u?.updated?.["date-parts"]?.[0];
    const date = Array.isArray(p) && Number.isInteger(p[0]) ? p.slice(0, 3).map((n: number, i: number) => String(n).padStart(i ? 2 : 4, "0")).join("-") : null;
    const id = `${type}|${doi}`;
    if (!out.has(id)) out.set(id, { type, doi, date, source: u?.source === "retraction-watch" ? "retraction-watch" : "publisher" });
  }
  // 순서가 바뀌어 오는 것만으로 '변경됨'이 되지 않게 정렬한다.
  return [...out.values()].sort((a, b) => (a.type + a.doi < b.type + b.doi ? -1 : 1)).slice(0, 20);
}

export function parseWork(it: Item, want: Set<string>): { ok: true; row: Saved } | { ok: false; doi: string; reason: string } {
  const doi = String(it?.DOI ?? "").toLowerCase();
  const no = (reason: string) => ({ ok: false as const, doi: doi || "(없음)", reason });
  if (!DOI.test(doi)) return no("DOI 형식 오류");
  if (!want.has(doi)) return no("요청하지 않은 DOI");
  const c = it["is-referenced-by-count"];
  if (typeof c !== "number" || !Number.isInteger(c) || c < 0) return no("인용 수가 0 이상의 정수가 아님");
  if (c > 1_000_000) return no("인용 수 과다");
  const raw = Array.isArray(it.title) ? it.title[0] : null;
  const t = typeof raw === "string" ? raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500) || null : null;
  const k = readNotices(it["updated-by"]);
  const r = k.some((n) => RETRACT.has(n.type)) && !k.some((n) => n.type === "reinstatement");
  return { ok: true, row: { d: doi, f: true, c, t, k: k.length ? k : null, r } };
}
