/* 개인 앱 묶음(허브 · 가계부 · 뚱계부 · hyonanest · 사진첩 · 여행 앨범) 로그인 문 (2027-01-01) — 플리쉬 로그인 문과 같은 방식.
   Cloudflare Pages의 모든 주소 앞에서 돈다. GitHub Pages에서는 쓰이지 않는다.
   원칙: 확인되지 않으면 닫는다(Fail closed). 설정이 빠졌거나 오류가 나면 503으로 닫는다. Apps Script 서버의 로그인 확인은 따로 그대로 있다.

   Cloudflare Pages 설정 (Production에만)
   - GOOGLE_CLIENT_ID : 구글 로그인 클라이언트 ID
   - ALLOWED_EMAILS   : 모든 앱을 열 수 있는 이메일
   - PHOTO_EMAILS     : 사진첩과 여행 앨범만 볼 수 있는 이메일 (없어도 됨)
   - GATE (KV 연결)   : 쿠키 서명 열쇠 보관. session-key를 지우면 모두 로그아웃된다
   이메일은 저장소에 적지 않는다. 고치면 node --test gate/gate.test.mjs 를 돌린다. */

const COOKIE = '__Host-gate';
const NONCE = '__Host-gate-nonce';
const SESSION_SEC = 30 * 24 * 3600;
const CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const RENEW_SEC = 24 * 3600;      // 하루에 한 번 기간을 늘려, 계속 쓰는 사람은 다시 로그인하지 않는다
/* 로그인 전에도 주는 것은 앱 아이콘뿐(로그인 화면, 홈 화면 추가) */
const ICONS = new Set(['/hub/icon-192.png', '/hub/icon-180.png', '/money/apple-touch-icon.png', '/buza/apple-touch-icon.png', '/hyonanest/apple-touch-icon.png', '/hub/travel/icon-180.png']);
/* 사진만 볼 수 있는 사람이 열 수 있는 곳. 돌려 쓴 주소(.. · 인코딩된 빗금)는 받지 않는다 */
const photoPath = (p) => /^\/hub\/(photobook|travel)\//.test(p) && !/\.\.|%2e|%2f|%5c|\/\/|\\/i.test(p);
const mayOpen = (e, path, conf) => conf.allowed.has(e) || (conf.photo.has(e) && photoPath(path));

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const jsonPart = (s) => JSON.parse(new TextDecoder().decode(unb64u(s)));
const random = () => b64u(crypto.getRandomValues(new Uint8Array(32)));

export async function onRequest(context) {
  try {
    return await gate(context);
  } catch (e) {
    console.error('gate', e && e.message);
    return closed();
  }
}

async function gate({ request, env, next }) {
  const url = new URL(request.url);
  const conf = readConfig(env);
  if (!conf || url.protocol !== 'https:') return closed();

  if (url.pathname === '/__auth/login') return request.method === 'POST' ? login(request, url, conf) : deny(405);
  if (url.pathname === '/__auth/logout') {
    if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) return deny(405);
    return reply({ ok: true }, 200, [setCookie(COOKIE, '', 0)]);
  }

  if (ICONS.has(url.pathname) && request.method === 'GET') return pass(await next(), 'public, max-age=86400');

  const me = await readSession(request, conf);
  const known = me && (conf.allowed.has(me.e) || conf.photo.has(me.e)) ? me.e : '';
  if (!known) return wantsPage(request) ? loginPage(conf, url.pathname) : deny(401);
  const email = known;
  if (!mayOpen(email, url.pathname, conf)) return deny(403, '이 계정으로는 볼 수 없는 화면이에요.');
  if (url.pathname === '/') return redirect('/hub/');

  const res = await next();
  const html = /text\/html|json/.test(res.headers.get('Content-Type') || '');
  const out = pass(res, html || !res.ok ? 'private, no-cache' : 'private, max-age=600');
  if (me.x - Date.now() / 1000 < SESSION_SEC - RENEW_SEC) out.headers.append('Set-Cookie', setCookie(COOKIE, await seal('web', email, SESSION_SEC, conf), SESSION_SEC));
  return out;
}
function pass(res, cache) {
  const out = new Response(res.body, res);
  out.headers.set('Cache-Control', cache);
  secure(out.headers);
  return out;
}

/* ── 설정 ── */
function readConfig(env) {
  const list = (v) => new Set(String(v || '').split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@]+@[^@]+$/.test(x)));
  const allowed = list(env.ALLOWED_EMAILS);
  if (!env.GOOGLE_CLIENT_ID || !env.GATE || !allowed.size) return null;
  return { clientId: env.GOOGLE_CLIENT_ID, kv: env.GATE, allowed, photo: list(env.PHOTO_EMAILS) };
}

/* ── 로그인 ── */
async function login(request, url, conf) {
  if (request.headers.get('Origin') !== url.origin) return deny(403);
  const body = await request.text();
  if (body.length > 8192) return deny(413);
  let credential = '';
  try { credential = String(JSON.parse(body).credential || ''); } catch (e) { return deny(400); }
  const email = await verifyGoogle(credential, readCookie(request, NONCE), conf.clientId);
  if (!email) return reply({ ok: false, error: '로그인을 확인하지 못했어요. 다시 눌러 주세요.', retry: true }, 401);
  if (!conf.allowed.has(email) && !conf.photo.has(email)) return reply({ ok: false, error: '허용되지 않은 계정이에요. 실장님께 말씀해 주세요.' }, 403);
  return reply({ ok: true }, 200, [setCookie(COOKIE, await seal('web', email, SESSION_SEC, conf), SESSION_SEC), setCookie(NONCE, '', 0)]);
}
/* 구글 ID 토큰 검증: 서명 · 발급자 · 대상 앱 · 만료 · nonce · 이메일 소유 확인 */
export async function verifyGoogle(token, nonce, clientId) {
  const p = token.split('.');
  if (p.length !== 3 || !nonce) return '';
  let head, c, sig;
  try { head = jsonPart(p[0]); c = jsonPart(p[1]); sig = unb64u(p[2]); } catch (e) { return ''; }
  if (head.alg !== 'RS256' || !head.kid) return '';
  const jwk = await googleKey(head.kid);
  if (!jwk) return '';
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, enc.encode(p[0] + '.' + p[1])))) return '';
  const now = Date.now() / 1000;
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return '';
  if (c.aud !== clientId || c.nonce !== nonce) return '';
  if (typeof c.exp !== 'number' || c.exp <= now || typeof c.iat !== 'number' || c.iat > now + 300) return '';
  const email = String(c.email || '').toLowerCase();
  const domain = email.split('@')[1];
  /* 구글이 소유를 보증하는 주소만: 지메일이거나, 그 도메인의 회사 계정(hd) */
  if (c.email_verified !== true || !domain || (domain !== 'gmail.com' && String(c.hd || '').toLowerCase() !== domain)) return '';
  return email;
}

let certs = { until: 0, keys: [] };
async function googleKey(kid) {
  const hit = () => certs.keys.find((k) => k.kid === kid);
  if (Date.now() < certs.until && hit()) return hit();
  const r = await fetch(CERTS);
  if (!r.ok) throw new Error('certs ' + r.status);
  const age = /max-age=(\d+)/.exec(r.headers.get('Cache-Control') || '');
  certs = { keys: (await r.json()).keys || [], until: Date.now() + Math.min(age ? +age[1] : 300, 86400) * 1000 };
  return hit();
}

/* ── 세션 쿠키 (HMAC 서명) ── */
let keyCache = { until: 0, raw: '', key: null };
async function sessionKey(conf) {
  if (keyCache.key && Date.now() < keyCache.until) return keyCache.key;
  let raw = await conf.kv.get('session-key');
  if (!raw) { raw = random(); await conf.kv.put('session-key', raw); }
  if (raw.length < 40) throw new Error('session key');
  const key = raw === keyCache.raw ? keyCache.key : await crypto.subtle.importKey('raw', enc.encode(raw), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  keyCache = { raw, key, until: Date.now() + 300000 };
  return key;
}
/* kind(web 쿠키 · app 표)를 서명에 넣어 서로 바꿔 쓸 수 없게 한다 */
async function seal(kind, email, sec, conf) {
  const body = b64u(enc.encode(JSON.stringify({ e: email, x: Math.floor(Date.now() / 1000) + sec })));
  return body + '.' + b64u(await crypto.subtle.sign('HMAC', await sessionKey(conf), enc.encode(kind + '.' + body)));
}
async function unseal(kind, value, conf) {
  const [body, sig, extra] = value.split('.');
  if (!body || !sig || extra !== undefined) return null;
  let bytes;
  try { bytes = unb64u(sig); } catch (e) { return null; }
  if (!(await crypto.subtle.verify('HMAC', await sessionKey(conf), bytes, enc.encode(kind + '.' + body)))) return null;
  const s = jsonPart(body);
  return typeof s.x === 'number' && s.x > Date.now() / 1000 && s.e ? s : null;
}
const readSession = (request, conf) => unseal('web', readCookie(request, COOKIE), conf);

/* ── 응답 ── */
function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
const setCookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const wantsPage = (r) => r.method === 'GET' && (r.headers.get('Accept') || '').includes('text/html');
function secure(h) {
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'SAMEORIGIN');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('X-Robots-Tag', 'noindex, nofollow');
}
function text(body, status, type = 'text/plain') {
  const r = new Response(body, { status, headers: { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' } });
  secure(r.headers);
  return r;
}
const closed = () => text('지금은 열 수 없어요.', 503);
const deny = (status, msg = '로그인이 필요해요.') => text(msg, status);
function redirect(to) {
  const r = new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
  secure(r.headers);
  return r;
}
function reply(data, status, cookies = []) {
  const r = text(JSON.stringify(data), status, 'application/json');
  cookies.forEach((c) => r.headers.append('Set-Cookie', c));
  return r;
}

const LOOK = [[/^\/money\//, '가계부', '/money/apple-touch-icon.png'], [/^\/buza\//, '가계부', '/buza/apple-touch-icon.png'], [/^\/hyonanest\//, 'hyonanest', '/hyonanest/apple-touch-icon.png'], [/^\/hub\/travel\//, '여행 앨범', '/hub/travel/icon-180.png'], [/^\/hub\/photobook\//, '젊은날의 회상', '/hub/icon-192.png']];
function loginPage(conf, path) {
  const [, name, icon] = LOOK.find((x) => x[0].test(path)) || [0, '박현아 앱', '/hub/icon-192.png'];
  const nonce = random();
  const script = random();
  const r = text(`<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${name}</title><meta name="theme-color" content="#f2f4f6"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="${name}">
<link rel="icon" href="${icon}"><link rel="apple-touch-icon" href="${icon}">
<style>*{box-sizing:border-box;margin:0}body{min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px 16px;background:#f2f4f6;color:#191f28;font-family:"Pretendard Variable",Pretendard,-apple-system,"Apple SD Gothic Neo",sans-serif;text-align:center}main{width:100%;max-width:360px;margin:auto}img{width:84px;height:84px;border-radius:19px}h1{margin-top:16px;font-size:26px;font-weight:700}h1+p{margin-top:8px;font-size:15px;font-weight:600}#b{display:flex;justify-content:center;min-height:44px;margin-top:28px}#b button{height:44px;padding:0 24px;border:1px solid #dadce0;border-radius:22px;background:#fff;color:#191f28;font:500 15px/1 inherit;font-family:inherit;cursor:pointer}#m{min-height:20px;margin-top:14px;font-size:13px;line-height:1.5;color:#4e5968;word-break:keep-all}footer{font-size:12px;color:#8b95a1}</style></head>
<body><main><img src="${icon}" alt=""><h1>${name}</h1><div id="b"></div><p id="m" role="status"></p></main><footer>© ${Math.max(2027, new Date().getFullYear())} PARK HYONA. All rights reserved.</footer>
<script nonce="${script}">
var m = document.getElementById('m'), box = document.getElementById('b');
function send(path, data) { return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).then(function (x) { return x.json(); }); }
function done(r) {
  m.textContent = '확인하고 있어요';
  send('/__auth/login', { credential: r.credential }).then(function (d) {
    if (!d.ok) { m.textContent = d.error; if (d.retry) setTimeout(function () { location.reload(); }, 1500); return; }
    try { sessionStorage.setItem('gate_cred', r.credential); } catch (e) {}
    location.reload();
  }).catch(function () { m.textContent = '연결하지 못했어요. 잠시 뒤 다시 눌러 주세요.'; });
}
function start() {
  google.accounts.id.initialize({ client_id: ${JSON.stringify(conf.clientId)}, callback: done, nonce: '${nonce}', ux_mode: 'popup', auto_select: false });
  google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'ko', width: 240 });
}
{
  var g = document.createElement('script'); g.src = 'https://accounts.google.com/gsi/client'; g.nonce = '${script}'; g.onload = start;
  g.onerror = function () { m.textContent = '구글 로그인을 불러오지 못했어요. 새로고침해 주세요.'; };
  document.head.appendChild(g);
}
</script></body></html>`, 401, 'text/html');
  r.headers.set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${script}' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; img-src 'self' data: https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  r.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  r.headers.append('Set-Cookie', setCookie(NONCE, nonce, 3600));
  return r;
}
