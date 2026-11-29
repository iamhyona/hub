/* 2026-11-29 실장님: 게임을 뺀 웹앱은 실장님 구글 계정(iamhyona@gmail.com)으로 로그인해야만 열림.
 * 각 앱 <head> 맨 위에 <script src="https://iamhyona.github.io/hub/gate.js"></script> 한 줄.
 * 같은 주소(iamhyona.github.io)라 한 번 로그인하면 30일 동안 모든 앱이 그대로 열림. */
(function () {
  var OWNER = ['iamhyona@gmail.com'], CID = '796915285398-n9gvmtacfb6schg9je2bknmlkgt4jkao.apps.googleusercontent.com', KEY = 'hn:gate', DAY = 864e5;
  function ok() { try { var g = JSON.parse(localStorage.getItem(KEY) || 'null'); return !!(g && OWNER.indexOf(g.e) >= 0 && g.exp > Date.now()); } catch (e) { return false; } }
  try { if (window.top !== window && window.top.location.host === location.host) return; } catch (e) {}   // 코발트룸 같은 내 앱 안에 들어간 화면은 바깥에서 이미 확인함
  if (ok()) return;
  var de = document.documentElement, hide = document.createElement('style');
  hide.textContent = 'html.hngate body > *:not(#hnGate){display:none !important} #hnGate{position:fixed;inset:0;z-index:2147483647;background:#101318;display:flex;align-items:center;justify-content:center;font-family:Pretendard,-apple-system,sans-serif}' +
    '#hnGate .b{width:min(340px,88vw);background:#1a1f27;border-radius:20px;padding:28px 24px;display:flex;flex-direction:column;gap:14px;align-items:center;color:#e5e8eb;text-align:center}#hnGate b{font-size:18px}#hnGate small{font-size:13px;color:#8b95a1;line-height:1.5}#hnGate .e{color:#ff6b75;font-size:13px;min-height:18px}#hnGate .g{min-height:44px}';
  de.classList.add('hngate'); (document.head || de).appendChild(hide);
  function box() {
    if (document.getElementById('hnGate')) return;
    var w = document.createElement('div'); w.id = 'hnGate';
    w.innerHTML = '<div class="b"><b>로그인이 필요해요</b><small>실장님 구글 계정으로만 열 수 있는 화면이에요</small><div class="g" id="hnGateBtn"></div><div class="e" id="hnGateErr"></div></div>';
    document.body.appendChild(w); btn();
  }
  function btn() {
    if (!window.google || !google.accounts || !google.accounts.id) { if (!btn.s) { btn.s = 1; var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = btn; document.head.appendChild(s); } return; }
    google.accounts.id.initialize({ client_id: CID, callback: done, ux_mode: 'popup', auto_select: true });
    google.accounts.id.renderButton(document.getElementById('hnGateBtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ko', width: 260 });
  }
  function done(r) {
    var p = {}; try { p = JSON.parse(decodeURIComponent(escape(atob(r.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) {}
    var e = String(p.email || '').toLowerCase();
    if (p.aud !== CID || !p.email_verified || OWNER.indexOf(e) < 0) { document.getElementById('hnGateErr').textContent = (e || '이 계정') + '은 들어올 수 없어요'; return; }
    try { localStorage.setItem(KEY, JSON.stringify({ e: e, exp: Date.now() + 30 * DAY })); } catch (x) {}
    de.classList.remove('hngate'); var g = document.getElementById('hnGate'); if (g) g.remove(); hide.remove();
  }
  if (document.body) box(); else document.addEventListener('DOMContentLoaded', box);
})();
