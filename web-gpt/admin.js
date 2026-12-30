/* 수집 관리 화면. 로그인 정보는 이 탭에만 두고(sessionStorage) 창을 닫으면 지워짐. 권한은 서버(RLS, 함수)가 다시 확인함 */
(() => {
  const { url, key } = window.LC_SUPABASE, KEY = 'lc_admin_session', $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Number(n || 0).toLocaleString('ko-KR');
  const when = s => s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '–';
  const MODE = { hourly: '정기 수집', retry: '실패분 재수집', dois: 'DOI 지정', oa: '공개 원문 확인', new: '새 논문 수집' }, STATE = { success: '✓ 성공', partial: '… 일부 완료', no_data: '– 대상 없음', failed: '✕ 실패', running: '실행 중' };
  let session = null, filter = 'all';
  try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { session = null; }
  const keep = s => { session = s && { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at }; try { s ? sessionStorage.setItem(KEY, JSON.stringify(session)) : sessionStorage.removeItem(KEY); } catch { /* 이 화면에서만 유지 */ } };

  async function auth(type, body) {
    const r = await fetch(`${url}/auth/v1/token?grant_type=${type}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const o = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(r.status === 400 ? '이메일이나 비밀번호가 맞지 않아요.' : r.status === 429 ? '시도가 너무 많아요. 잠시 후 다시 해 주세요.' : '로그인하지 못했어요. 잠시 후 다시 해 주세요.');
    keep(o);
  }
  async function api(path, opt = {}) {
    if (session.expires_at * 1000 - Date.now() < 60000) await auth('refresh_token', { refresh_token: session.refresh_token }).catch(() => { throw Object.assign(Error('로그인이 끝났어요. 다시 로그인해 주세요.'), { login: true }); });
    const r = await fetch(url + path, { ...opt, headers: { apikey: key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' } });
    const o = await r.json().catch(() => null);
    if (r.status === 401 && !path.startsWith('/functions')) throw Object.assign(Error('로그인이 끝났어요. 다시 로그인해 주세요.'), { login: true });
    if (!r.ok) throw Object.assign(Error(o?.error || '불러오지 못했어요. 잠시 후 다시 해 주세요.'), { data: o });
    return o;
  }
  function show(what, text = '') {
    $('login').hidden = what !== 'login'; $('body').hidden = what !== 'body'; $('out').hidden = what === 'login';
    $('msg').hidden = what !== 'msg'; $('msg').textContent = what === 'msg' ? text : ''; $('loginMsg').textContent = what === 'login' ? text : '';
  }
  function trouble(e) { if (e.login) { keep(null); show('login', e.message); } else show('msg', e.message); }

  async function load() {
    const q = filter === 'bad' ? '&or=(status.eq.failed,rejected.gt.0,failed.gt.0)' : filter === 'oa' ? '&mode=eq.oa' : '&mode=neq.oa';
    const [s, logs] = await Promise.all([api('/rest/v1/rpc/collect_stats', { method: 'POST', body: '{}' }), api('/rest/v1/collect_logs?select=*&order=id.desc&limit=50' + q)]);
    if (!s) return show('msg', '이 계정에는 관리자 권한이 없어요.');
    show('body');
    const card = (a, b, c) => `<div class="panel"><span class="muted">${a}</span><b>${b}</b><span class="muted">${c}</span></div>`;
    $('kpis').innerHTML = card('최근 수집', when(s.last_success), '30분마다 자동 실행')
      + card('24시간 수집', fmt(s.checked_24h) + '편', `새로 채우거나 바뀐 값 ${fmt(s.changed_24h)}건`)
      + card('7일 성공률', s.runs_7d ? (s.ok_7d / s.runs_7d * 100).toFixed(1) + '%' : '–', `${fmt(s.runs_7d)}회 중 ${fmt(s.ok_7d)}회`)
      + card('전체 진행', (s.targets ? Math.floor(s.checked / s.targets * 100) : 0) + '%', `${fmt(s.checked)} / ${fmt(s.targets)}편 확인`)
      + card('철회 논문', fmt(s.retracted) + '편', `Crossref에서 찾은 ${fmt(s.found)}편 중`)
      + (s.oa ? card('공개 원문 확인', Math.floor((s.oa.total - s.oa.left) / s.oa.total * 100) + '%', `${fmt(s.oa.total - s.oa.left)} / ${fmt(s.oa.total)}건`) + card('원문을 볼 수 있는 논문', fmt(+s.oa.here + +s.oa.publisher) + '건', `사이트에서 ${fmt(s.oa.here)}건, 출판사에서 ${fmt(s.oa.publisher)}건`) : '');
    $('failing').textContent = s.failing ? `다시 받을 논문 ${fmt(s.failing)}편` : '실패한 논문이 없어요';
    document.querySelector('[data-run=retry]').disabled = !s.failing;
    $('logs').innerHTML = logs.length ? `<table><thead><tr><th>시작</th><th>종료</th><th>종류</th><th>결과</th><th class="r">요청</th><th class="r">찾음</th><th class="r">없음</th><th class="r">변경</th><th class="r">제외</th><th class="r">실패</th><th class="r">호출</th><th>내용</th></tr></thead><tbody>${logs.map(l => `<tr><td>${when(l.started_at)}</td><td>${when(l.finished_at)}</td><td>${MODE[l.mode] || esc(l.mode)}</td><td class="${l.status === 'failed' ? 'bad' : l.status === 'success' ? 'good' : ''}">${STATE[l.status] || esc(l.status)}</td>${[l.requested, l.found, l.not_found, l.changed, l.rejected, l.failed, l.api_calls].map(n => `<td class="r">${fmt(n)}</td>`).join('')}<td class="w">${esc(l.error)}${l.samples?.length ? `<details><summary>예시 ${l.samples.length}건</summary>${l.samples.map(x => `<div><code>${esc(x.doi)}</code> ${esc(x.reason)}</div>`).join('')}</details>` : ''}</td></tr>`).join('')}</tbody></table>` : `<p class="muted">${filter === 'bad' ? '오류가 없어요.' : '아직 기록이 없어요.'}</p>`;
  }
  async function run(body) {
    const btns = document.querySelectorAll('#body button'); btns.forEach(b => b.disabled = true);
    $('runMsg').className = ''; $('runMsg').textContent = '받고 있어요. 최대 2분쯤 걸려요.';
    try {
      const r = await api('/functions/v1/collect-crossref', { method: 'POST', body: JSON.stringify(body) });
      $('runMsg').textContent = `${STATE[r.status]}. 요청 ${fmt(r.requested)}편, 찾음 ${fmt(r.found)}편, 변경 ${fmt(r.changed)}건${r.failed ? `, 실패 ${fmt(r.failed)}편` : ''}${r.error ? '. ' + r.error : ''}`;
    } catch (e) { if (e.login) return trouble(e); $('runMsg').className = 'bad'; $('runMsg').textContent = e.message; }
    finally { btns.forEach(b => b.disabled = false); }
    await load().catch(trouble);
  }
  $('login').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); try { await auth('password', { email: f.get('email'), password: f.get('password') }); e.target.reset(); await load(); } catch (x) { x.login = true; trouble(x); } };
  $('out').onclick = () => { const t = session?.access_token; keep(null); show('login'); if (t) fetch(url + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + t } }).catch(() => {}); };
  $('reload').onclick = () => load().catch(trouble);
  document.querySelectorAll('[data-run]').forEach(b => b.onclick = () => run({ mode: b.dataset.run }));
  document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { filter = b.dataset.filter; document.querySelectorAll('[data-filter]').forEach(x => x.setAttribute('aria-pressed', x === b)); load().catch(trouble); });
  $('doiForm').onsubmit = e => { e.preventDefault(); const dois = e.target.dois.value.split(/\s+/).filter(Boolean); if (dois.length) run({ mode: 'dois', dois }); };
  session ? load().catch(trouble) : show('login');
})();
