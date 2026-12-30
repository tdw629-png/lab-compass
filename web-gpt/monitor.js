/* 운영 모니터링 화면. 읽기만 함. 로그인은 수집 관리(admin.html)와 같은 방식이며 권한은 서버(monitor_snapshot)가 다시 확인함 */
(() => {
  const { url, key } = window.LC_SUPABASE, { evaluate, LABEL } = window.LCMonitorRules, SAMPLES = window.LCMonitorSamples, KEY = 'lc_admin_session', $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MARK = { ok: '✓', warn: '!', bad: '✕', unknown: '?' }, ALL = { ok: '모두 정상이에요', warn: '살펴볼 항목이 있어요', bad: '바로 조치할 항목이 있어요', unknown: '확인하지 못한 항목이 있어요' };
  let session = null, busy = false, turn = 0;
  try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { session = null; }
  const keep = s => { session = s && { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at }; try { s ? sessionStorage.setItem(KEY, JSON.stringify(session)) : sessionStorage.removeItem(KEY); } catch { /* 이 화면에서만 유지 */ } };
  const need = m => Object.assign(Error(m), { login: true });

  async function auth(type, body) {
    const r = await fetch(`${url}/auth/v1/token?grant_type=${type}`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw need(r.status === 400 ? '이메일이나 비밀번호가 맞지 않아요.' : r.status === 429 ? '시도가 너무 많아요. 잠시 후 다시 해 주세요.' : '로그인하지 못했어요. 잠시 후 다시 해 주세요.');
    keep(o);
  }
  async function snapshot() {
    if (session.expires_at * 1000 - Date.now() < 60000) await auth('refresh_token', { refresh_token: session.refresh_token }).catch(e => { throw e.login ? need('로그인이 끝났어요. 다시 로그인해 주세요.') : e; });
    const r = await fetch(url + '/rest/v1/rpc/monitor_snapshot', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { apikey: key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: '{}' });
    if (r.status === 401) throw need('로그인이 끝났어요. 다시 로그인해 주세요.');
    if (!r.ok) throw Error('http_' + r.status);
    return r.json();
  }
  function show(what, text = '') {
    $('login').hidden = what !== 'login'; $('body').hidden = what !== 'body'; $('out').hidden = !session;
    $('msg').hidden = what !== 'msg'; $('msg').textContent = what === 'msg' ? text : ''; $('loginMsg').textContent = what === 'login' ? text : '';
  }
  const list = (title, a) => a.length ? `<h3>${title}</h3><ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  function draw(s, fake) {
    const r = evaluate(s);
    show('body'); $('fake').hidden = !fake; $('fake').textContent = fake ? `시험 자료예요: ${fake}. 실제 서비스 상태가 아니에요.` : '';
    $('all').innerHTML = `<span class="tag ${r.status}">${MARK[r.status]} ${LABEL[r.status]}</span> ${ALL[r.status]}`;
    $('at').textContent = r.at ? '확인한 시각 ' + new Date(r.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '';
    $('items').innerHTML = r.items.map(i => `<article class="panel ${i.status}" data-item="${i.id}" data-status="${i.status}"><div class="row"><h2>${esc(i.name)}</h2><span class="tag">${MARK[i.status]} ${LABEL[i.status]}</span></div>
      <p class="big">${esc(i.value)}</p>${i.meter != null ? `<div class="meter"><i style="width:${i.meter}%"></i></div>` : ''}<p class="muted">${esc(i.note)}</p>
      ${i.cause.length || i.fix.length ? `<div class="why">${list('원인', i.cause)}${list('개선 방법', i.fix)}</div>` : ''}
      <h3>판정 기준</h3><dl><dt>정상</dt><dd>${esc(i.basis.ok)}</dd><dt>경고</dt><dd>${esc(i.basis.warn)}</dd><dt>위험</dt><dd>${esc(i.basis.bad)}</dd></dl>
      ${i.detail.length ? `<h3>자세히</h3><dl>${i.detail.map(([a, b, c]) => `<dt>${esc(a)}</dt><dd>${c && c !== 'ok' ? `<span class="tag ${c}">${LABEL[c]}</span> ` : ''}${esc(b)}</dd>`).join('')}</dl>` : ''}</article>`).join('');
  }
  async function load() {
    const mine = ++turn, pick = $('pick').value;
    busy = false; $('reload').disabled = false; // 앞선 확인이 끝나기 전에 상황을 바꿔도 버튼이 잠긴 채로 남지 않게 함
    if (pick) return draw(SAMPLES[pick][1], SAMPLES[pick][0]);
    if (!session) return show('login');
    if ($('body').hidden || !$('fake').hidden) show('msg', '상태를 확인하고 있어요.');
    busy = true; $('reload').disabled = true;
    try {
      const s = await snapshot(); if (mine !== turn) return;
      s ? draw(s) : show('msg', '이 계정에는 관리자 권한이 없어요.');
    } catch (e) {
      if (mine !== turn) return;
      if (e.login) { keep(null); show('login', e.message); } else show('msg', '상태를 불러오지 못했어요. DB나 인터넷 연결에 문제가 있을 수 있어요. 1분 뒤 다시 확인하며, Supabase 대시보드에서 프로젝트가 켜져 있는지 봐 주세요.');
    } finally { if (mine === turn) { busy = false; $('reload').disabled = false; } }
  }
  $('pick').innerHTML = '<option value="">실제 운영 자료</option>' + Object.entries(SAMPLES).map(([k, [l]]) => `<option value="${k}">시험: ${esc(l)}</option>`).join('');
  $('pick').onchange = load; $('reload').onclick = load;
  $('login').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target), b = e.target.querySelector('button'); b.disabled = true;
    try { await auth('password', { email: f.get('email'), password: f.get('password') }); e.target.reset(); await load(); } catch (x) { show('login', x.login ? x.message : '연결하지 못했어요. 인터넷 상태를 확인해 주세요.'); } finally { b.disabled = false; }
  };
  $('out').onclick = () => { const t = session?.access_token; keep(null); turn++; $('pick').value = ''; $('items').innerHTML = ''; show('login'); if (t) fetch(url + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + t } }).catch(() => {}); };
  setInterval(() => { if (session && !busy && !document.hidden && !$('pick').value) load(); }, 60000);
  load();
})();
