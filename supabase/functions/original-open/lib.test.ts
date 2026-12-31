// 실행: node --test --experimental-strip-types supabase/functions/original-open/lib.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pdfStream, readAsk } from "./lib.ts";
const ask = (q: string) => readAsk(new URL("https://x/?" + q));
const src = (...parts: string[]) => new ReadableStream<Uint8Array>({ start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } });
test("번호만 받고 주소는 받지 않음", () => {
  assert.equal(ask("id=r184440e6d257e55cadd3f3165")?.p_id, "r184440e6d257e55cadd3f3165");
  assert.equal(ask("kind=paper&q=10.1/a%2Fb")?.p_q, "10.1/a/b");
  for (const q of ["", "id=../x", "url=https://a.org/x.pdf", "kind=report&q=1", "kind=paper&q=", "kind=paper&q=a%20b", "kind=paper&q=" + "a".repeat(300)]) assert.equal(ask(q), null, q);
});
test("PDF는 내용 그대로 전달", async () => assert.equal(await new Response(await pdfStream(src("%P", "DF-1.7 ", "abc"))).text(), "%PDF-1.7 abc"));
test("PDF가 아니면 전달하지 않음", async () => { for (const s of [src("<html>login</html>"), src("%PD"), src()]) assert.equal(await pdfStream(s), null); });
test("너무 큰 파일은 끊음", async () => { await assert.rejects(new Response(await pdfStream(src("%PDF-", "12345", "67890"), 12)).text()); });
