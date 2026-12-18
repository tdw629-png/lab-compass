// 2026-12-18 연구 성과·사이트 자료 적재 완료 후 잠금 (적재 때는 loader_tokens 토큰으로 research_tables/research_chunks에 upsert)
Deno.serve(() => new Response(JSON.stringify({ ok: false, error: "gone" }), { status: 410, headers: { "Content-Type": "application/json" } }));
