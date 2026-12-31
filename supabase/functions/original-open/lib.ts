// 원문 바로 전달에 쓰는 검사(외부 의존성 없음 → 단위 테스트 대상)
export const MAX = 25_000_000;
export type Ask = { p_id: string | null; p_kind: string | null; p_q: string | null };
/** 요청은 등록된 파일 번호(id) 또는 자료 번호(kind, q)만 받음. 주소를 직접 받지 않음 */
export function readAsk(u: URL): Ask | null {
  const id = u.searchParams.get("id"), kind = u.searchParams.get("kind"), q = u.searchParams.get("q")?.trim();
  if (id) return /^r?[0-9a-f]{16,64}$/.test(id) ? { p_id: id, p_kind: null, p_q: null } : null;
  if ((kind === "paper" || kind === "patent") && q && q.length <= 220 && !/[\s\u0000-\u001f]/.test(q)) return { p_id: null, p_kind: kind, p_q: q };
  return null;
}
/** 첫 조각이 PDF인지 확인하고, 25MB를 넘으면 끊는 흐름으로 바꿔 돌려줌. PDF가 아니면 null */
export async function pdfStream(body: ReadableStream<Uint8Array>, max = MAX): Promise<ReadableStream<Uint8Array> | null> {
  const rd = body.getReader(); let head = new Uint8Array(0);
  while (head.length < 5) {
    const { done, value } = await rd.read(); if (done) break;
    const n = new Uint8Array(head.length + value.length); n.set(head); n.set(value, head.length); head = n;
  }
  if (new TextDecoder("latin1").decode(head.slice(0, 5)) !== "%PDF-") { await rd.cancel().catch(() => {}); return null; }
  let sent = head.length;
  return new ReadableStream<Uint8Array>({
    start(c) { c.enqueue(head); },
    async pull(c) {
      try {
        const { done, value } = await rd.read(); if (done) return c.close();
        sent += value.length; if (sent > max) { await rd.cancel().catch(() => {}); return c.error(new Error("too large")); }
        c.enqueue(value);
      } catch (e) { c.error(e); }
    },
    cancel(why) { return rd.cancel(why); },
  });
}
