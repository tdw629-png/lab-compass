// 공개 원문 분류(외부 의존성 없음 → 단위 테스트 대상)
export type Host = { ok: number; bad: number };
export type Class = { f: "0" | "1" | "2" | "3" | "4" | "?"; alt: "0" | "2"; u?: string; s?: string; l?: string | null };

export const hostOf = (u: string) => new URL(u).hostname;

/** 받아 본 결과로 주소를 믿을지 정한다. 3번 이상 받아 보기 전에는 논문마다 직접 확인한다. */
export function trust(h?: Host): "yes" | "no" | "unknown" {
  const n = h ? h.ok + h.bad : 0;
  if (!h || n < 3) return "unknown";
  const p = h.ok / n;
  return p >= .75 ? "yes" : p <= .34 ? "no" : n >= 12 ? "no" : "unknown";
}

/** 공개 주소를 검사한다. 내부 주소나 IP, DOI 연결 주소는 PDF 주소로 쓰지 않는다. */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 600) return null;
  try {
    let u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    const h = u.hostname;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h) || /^[\d.]+$/.test(h) || /(^|\.)(localhost|local|internal|test|invalid)$/i.test(h) || /^(dx\.)?doi\.org$/i.test(h)) return null;
    // PMC는 PDF를 바로 주지 않아 같은 자료를 주는 Europe PMC 주소로 바꾼다.
    const pmc = /(^|\.)ncbi\.nlm\.nih\.gov$/.test(h) && /\/(PMC\d{1,10})(\/|$)/i.exec(u.pathname)?.[1];
    if (pmc) u = new URL(`https://europepmc.org/articles/${pmc.toUpperCase()}?pdf=render`);
    return u.href;
  } catch { return null; }
}

/** "?"는 PDF를 실제로 받을 수 있는지 확인이 필요하다는 뜻. alt는 받을 수 없을 때의 표시. */
export function classify(p: any): Class {
  if (!p?.isOpenAccess) return { f: "0", alt: "0" };
  const s = String(p.openAccessPdf?.status ?? "").toUpperCase(), l = p.openAccessPdf?.license ? String(p.openAccessPdf.license).slice(0, 40) : null;
  // 출판사 페이지 자체가 무료인 경우만 DOI로 연결한다. GREEN은 저장소 사본이라 출판사 페이지는 유료일 수 있다.
  const alt = ["GOLD", "HYBRID", "BRONZE", "DIAMOND"].includes(s) ? "2" : "0";
  // 사이트 안에서 보여 주는 것은 이용 허락이 분명한 것만(CC 라이선스, 공공 영역, 전면 공개 학술지)
  const free = /^(CC|public)/i.test(l ?? "") || s === "GOLD" || s === "DIAMOND";
  const u = free ? safeUrl(p.openAccessPdf?.url) : null;
  return u ? { f: "?", alt, u, s, l } : { f: alt, alt };
}

/** 물어본 DOI와 응답을 짝짓는다. Semantic Scholar는 일부 논문을 null로도 알리지 않고 응답에서 빼는 경우가 있어, 개수가 다르면 순서 대신 DOI로 맞춘다.
 *  짝을 확인하지 못한 DOI는 undefined로 둔다(null은 "자료 없음"). 응답이 크게 모자라거나 남으면 믿지 않고 오류로 본다. */
export function pair(dois: string[], got: any[]): Map<string, any> {
  if (got.length > dois.length || got.length < dois.length * .9) throw new Error(`응답 건수가 요청과 크게 다름 (${got.length}/${dois.length})`);
  if (got.length === dois.length) return new Map(dois.map((d, k) => [d, got[k]]));
  const at = new Map<string, number>();
  got.forEach((p, k) => { const d = p?.externalIds?.DOI; if (typeof d === "string") at.set(d.toLowerCase(), k); });
  const out = new Map<string, any>();
  for (let i = 0, j = 0; i < dois.length;) {
    // 다음에 DOI가 맞는 자리까지를 한 구간으로 보고, 구간의 개수가 같을 때만 순서로 맞춘다.
    let e = i; while (e < dois.length && !((at.get(dois[e]) ?? -1) >= j)) e++;
    const f = e < dois.length ? at.get(dois[e])! : got.length, same = e - i === f - j;
    for (let n = i; n < e; n++) out.set(dois[n], same ? got[j + n - i] : undefined);
    if (e < dois.length) out.set(dois[e], got[f]);
    i = e + 1; j = f + 1;
  }
  return out;
}
