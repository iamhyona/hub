/* 새 주소의 /hub/gate.js (2027-01-01). 로그인은 서버 쪽 로그인 문(functions/_middleware.js)이 이미 확인했으므로 여기서는 다시 묻지 않는다.
   하는 일: 방금 한 구글 로그인을 가계부 서버 로그인으로 한 번 이어 주고, 접속 기록을 예전처럼 남긴다. */
(function () {
  try { var c = sessionStorage.getItem('gate_cred'); if (c) { window.hnCred = c; sessionStorage.removeItem('gate_cred'); localStorage.setItem('hn:gate', JSON.stringify({ e: JSON.parse(atob(c.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email })); }   // 이메일은 접속 기록에만 씀
  } catch (e) {}
  try { if (window.top !== window && window.top.location.host === location.host) return; } catch (e) {}
/*@LOG@*/
  watch();
})();
