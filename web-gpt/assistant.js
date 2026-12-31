/* AI 도우미: 사용법·기능·오류를 지식베이스 문서에서 찾아 답함 (서버 함수 rag-assistant)
   - 질문만 보냄. 답에 쓴 문서 제목과 출처를 함께 보여 주고, 근거가 없으면 확인할 수 없다고 알림
   - 대화는 이 화면에만 두고 저장하지 않음. 새로고침하면 지워짐
   - 기존 함수와 자료는 바꾸지 않음. 끄려면 LC_SUPABASE에 assistant: false, 없애려면 index.html의 assistant.js 줄만 지우면 됨 */
(() => {
  const c = window.LC_SUPABASE;
  if (!c?.url || !c?.key || c.assistant === false || window.claude?.use) return;
  const MAX = 300, WAIT = 60000, ASK = ['처음에는 어떻게 사용하나요?', '저장한 연구실을 다른 기기로 옮기려면?', '분야별 순위는 어떻게 정하나요?', '원문이 열리지 않아요'];
  const e = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const rows = []; let ctl = null, box = null;
  const $ = s => box.querySelector(s);
  const css = `#lcqOpen{position:fixed;right:20px;bottom:22px;z-index:5;display:inline-flex;align-items:center;gap:7px;padding:11px 16px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--accent);font-weight:650;box-shadow:0 4px 16px #172d3625}
#lcq{width:min(620px,calc(100% - 24px));max-height:86dvh;padding:0;border:1px solid var(--line);border-radius:16px;overflow:hidden;color:var(--ink);background:var(--paper)}#lcq[open]{display:flex;flex-direction:column}#lcq p{margin:0;line-height:1.65}
#lcq .lcq-top{display:flex;justify-content:space-between;align-items:start;gap:12px;padding:20px 22px 14px;border-bottom:1px solid var(--line)}#lcq h2{margin:0 0 4px;font-size:1.25rem}#lcq .lcq-top p,#lcq small{font-size:.86rem;color:var(--muted)}
#lcqLog{flex:1;min-height:120px;overflow:auto;padding:16px 22px;display:grid;gap:16px;align-content:start}.lcq-ex{display:flex;flex-wrap:wrap;gap:8px}.lcq-q{justify-self:end;max-width:88%;padding:9px 14px;border-radius:12px;background:var(--soft);overflow-wrap:anywhere}
.lcq-a{display:grid;gap:10px}.lcq-a>p{white-space:pre-line;overflow-wrap:anywhere}.lcq-none{padding:12px 15px;border-radius:12px;background:var(--quiet)}.lcq-src{margin:0;padding:12px 15px;list-style:none;border-radius:12px;background:var(--quiet);display:grid;gap:9px;font-size:.88rem}.lcq-src b{display:block;font-weight:650}.lcq-src small{display:block;overflow-wrap:anywhere}#lcq .lcq-src details{padding:0;margin:0;border:0;background:none}#lcq .lcq-src summary{display:inline-flex;padding:0;margin-top:4px;color:var(--accent)}.lcq-src details p{margin-top:4px!important;white-space:pre-line;overflow-wrap:anywhere}
#lcq form,#lcqLog,.lcq-a,.lcq-src{grid-template-columns:minmax(0,1fr)}#lcqSend{flex:none;white-space:nowrap}#lcq form{display:grid;gap:8px;padding:14px 22px 18px;border-top:1px solid var(--line)}.lcq-row{display:flex;gap:8px}.lcq-row input{flex:1;min-width:0;padding:11px 12px;border:1px solid var(--hair,var(--line));border-radius:10px;background:var(--paper);color:var(--ink);font:inherit}
@media(max-width:620px){#lcqOpen{right:12px;bottom:14px;padding:10px 13px}#lcq .lcq-top,#lcqLog,#lcq form{padding-left:16px;padding-right:16px}}@media print{#lcqOpen,#lcq{display:none!important}}`;

  function answerHTML(r, i) {
    if (!r.done) return '<p class="muted">문서를 찾아 읽고 있어요…</p>';
    if (r.error) return `<p class="lcq-none" role="alert">${e(r.error)}</p><div class="lcq-ex"><button type="button" class="btn" data-lcq="retry" data-i="${i}">다시 시도</button></div>`;
    if (r.status !== 'ok') return `<p class="lcq-none">${e(r.answer)} 다른 표현으로 다시 물어보거나, 연구실을 찾는 질문이라면 연구실 탐색 Agent를 이용해 주세요.</p>${window.LCAgent ? '<div class="lcq-ex"><button type="button" class="btn" data-lcq="agent">연구실 탐색 Agent 열기</button></div>' : ''}`;
    return `<p>${e(r.answer)}</p><ul class="lcq-src" aria-label="답변에 사용한 문서">${r.sources.map(d => `<li><b>${e(d.title)} › ${e(d.section)}${d.confirmed ? '' : ' (확인 필요)'}</b><small>${e(d.id)} · 버전 ${e(d.version)} · 출처 ${e(d.files.join(', ') || '확인된 출처 없음')}</small><details><summary>문서 원문 보기</summary><p>${e(d.text)}</p></details></li>`).join('')}</ul>`;
  }
  function draw() {
    $('#lcqLog').innerHTML = rows.length ? rows.map((r, i) => `<p class="lcq-q">${e(r.q)}</p><div class="lcq-a">${answerHTML(r, i)}</div>`).join('') : `<p class="muted">이렇게 물어볼 수 있어요.</p><div class="lcq-ex">${ASK.map((q, i) => `<button type="button" class="btn" data-lcq="ex" data-i="${i}">${q}</button>`).join('')}</div>`;
    $('#lcqSend').textContent = ctl ? '중지' : '질문하기';
    const qs = box.querySelectorAll('.lcq-q'); if (qs.length) qs[qs.length - 1].scrollIntoView({ block: 'start' });
  }
  async function ask(q, row) {
    q = q.replace(/\s+/g, ' ').trim();
    if (ctl) return;
    if (!/[\p{L}\p{N}]/u.test(q)) { $('#lcqMsg').textContent = '질문을 입력해 주세요.'; $('#lcqText').focus(); return; }
    $('#lcqMsg').textContent = '';
    if (row) Object.assign(row, { done: false, error: '' }); else { rows.push(row = { q }); if (rows.length > 10) rows.shift(); }
    const mine = ctl = new AbortController(); let late = false; const timer = setTimeout(() => { late = true; mine.abort(); }, WAIT);
    draw();
    try {
      const r = await fetch(c.url + '/functions/v1/rag-assistant', { method: 'POST', signal: mine.signal, headers: { apikey: c.key, Authorization: 'Bearer ' + c.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !['ok', 'no_context'].includes(d?.status)) throw Object.assign(Error(d?.message ? d.message + '.' : '지금은 답할 수 없어요. 잠시 후 다시 시도해 주세요.'), { shown: true });
      if (typeof d.answer !== 'string' || !Array.isArray(d.sources) || d.status === 'ok' && !d.sources.length) throw Object.assign(Error('답변을 확인하지 못했어요. 다시 시도해 주세요.'), { shown: true });
      Object.assign(row, { status: d.status, answer: d.answer, sources: d.sources });
    } catch (x) { row.error = x.shown ? x.message : late ? '응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.' : mine.signal.aborted ? '중지했어요.' : '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'; }
    finally { clearTimeout(timer); row.done = true; ctl = null; draw(); }
  }
  function build() {
    box = document.createElement('dialog'); box.id = 'lcq'; box.setAttribute('aria-labelledby', 'lcqTitle');
    box.innerHTML = `<div class="lcq-top"><div><h2 id="lcqTitle">AI 도우미</h2><p>사용법, 기능, 오류 해결을 안내 문서에서 찾아 답해요.</p></div><button type="button" class="icon" data-lcq="close" aria-label="닫기">${ico('x', 20)}</button></div><div id="lcqLog" aria-live="polite"></div>
    <form><div class="lcq-row"><input id="lcqText" type="text" maxlength="${MAX}" autocomplete="off" aria-label="AI 도우미에게 질문" placeholder="예: 비교는 몇 곳까지 할 수 있나요?"><button class="btn primary" id="lcqSend">질문하기</button></div><small id="lcqMsg" role="status"></small><small>질문은 Google Gemini로 전달돼요. 이름이나 연락처는 적지 마세요. AI가 잘못 답할 수 있으니 출처를 확인하세요.</small></form>`;
    document.body.append(box);
    box.addEventListener('submit', ev => { ev.preventDefault(); if (ctl) { ctl.abort(); return; } const t = $('#lcqText'), q = t.value; if (/[\p{L}\p{N}]/u.test(q)) t.value = ''; ask(q); });
    box.addEventListener('close', () => ctl?.abort());
    box.addEventListener('click', ev => {
      const b = ev.target.closest('[data-lcq]'); if (!b) return; const w = b.dataset.lcq;
      if (w === 'close') box.close(); if (w === 'ex') ask(ASK[b.dataset.i]); if (w === 'retry') ask(rows[b.dataset.i].q, rows[b.dataset.i]);
      if (w === 'agent') { box.close(); window.LCAgent.open(); }
    });
  }
  function open() { if (!box) build(); if (!box.open) box.showModal(); draw(); $('#lcqText').focus(); }
  function start() {
    document.head.insertAdjacentHTML('beforeend', '<style>' + css + '</style>');
    document.body.insertAdjacentHTML('beforeend', `<button type="button" id="lcqOpen">${ico('message-circle', 18)}AI 도우미</button>`);
    document.getElementById('lcqOpen').addEventListener('click', open);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.LCAssistant = { open };
})();
