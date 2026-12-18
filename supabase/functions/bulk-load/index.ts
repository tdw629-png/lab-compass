// 2026-12-18 일회용 적재 완료 후 잠금
Deno.serve(() => new Response(JSON.stringify({ ok: false, error: "gone" }), { status: 410, headers: { "Content-Type": "application/json" } }));
