import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/_middleware.js';

const O = 'https://app.test', CID = 'cid';
const b = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Cache-Control': 'max-age=100' } });
console.error = () => {};
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) }; };
const env = (o = {}) => ({ GOOGLE_CLIENT_ID: CID, ALLOWED_EMAILS: 'a@gmail.com, p@corp.kr', GATE: store, ...o });
const store = kv();
const go = async (path, { e = env(), ...init } = {}) => {
  let passed = false;
  const res = await onRequest({ request: new Request(O + path, init), env: e, next: async () => { passed = true; return new Response('SECRET'); } });
  return { res, passed };
};
const html = { Accept: 'text/html' };
const sign = async (over = {}, head = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const s = b({ alg: 'RS256', kid: 'k1', ...head }) + '.' + b({ iss: 'https://accounts.google.com', aud: CID, nonce: 'N', exp: now + 3600, iat: now, email: 'a@gmail.com', email_verified: true, ...over });
  return s + '.' + Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, Buffer.from(s))).toString('base64url');
};
const login = async (token, { origin = O, nonce = 'N', e } = {}) => (await go('/__auth/login', { e, method: 'POST', headers: { Origin: origin, Cookie: '__Host-gate-nonce=' + nonce }, body: JSON.stringify({ credential: token }) })).res;
const cookieOf = (r) => r.headers.getSetCookie().find((c) => c.startsWith('__Host-gate=')).split(';')[0];

test('로그인 전에는 어떤 파일도 넘기지 않는다', async () => {
  for (const p of ['/', '/index.html', '/hub/', '/hub/photobook/photos/a.jpg', '/money/index.html', '/hub/icon-512.png', '/hub/icon-192.png/', '/__auth/x', '/manifest.webmanifest', '/_routes.json', '/%69ndex.html', '//index.html', '/nope'])
    for (const headers of [html, {}]) { const { res, passed } = await go(p, { headers }); assert.equal(passed, false, p); assert.equal(res.status, 401, p); assert.ok(!(await res.text()).includes('SECRET')); }
});
test('설정이 빠지거나 오류가 나면 닫힌다', async () => {
  const broken = { get: async () => { throw new Error('x'); } };
  const good = cookieOf(await login(await sign()));
  for (const o of [{ ALLOWED_EMAILS: '' }, { ALLOWED_EMAILS: undefined }, { GOOGLE_CLIENT_ID: '' }, { GATE: undefined }]) { const r = await go('/', { e: env(o), headers: { ...html, Cookie: good } }); assert.equal(r.passed, false); assert.equal(r.res.status, 503); }
  const fresh = await import('../functions/_middleware.js?fresh');
  const res = await fresh.onRequest({ request: new Request(O + '/', { headers: { Cookie: good } }), env: env({ GATE: broken }), next: async () => assert.fail('열림') });
  assert.equal(res.status, 503);
});
test('허용 계정은 열리고, 명단에서 빼면 바로 막힌다', async () => {
  const r = await login(await sign()); assert.equal(r.status, 200);
  const Cookie = cookieOf(r);
  const ok = await go('/hub/', { headers: { ...html, Cookie } }); assert.equal(ok.passed, true); assert.equal(await ok.res.text(), 'SECRET'); assert.match(ok.res.headers.get('Cache-Control'), /private/); assert.equal(ok.res.headers.getSetCookie().length, 0);
  assert.equal((await go('/', { e: env({ ALLOWED_EMAILS: 'p@corp.kr' }), headers: { Cookie } })).passed, false);
  assert.equal((await go('/', { headers: { Cookie: Cookie.slice(0, -4) + 'AAAA' } })).passed, false);
  const forged = '__Host-gate=' + b({ e: 'a@gmail.com', x: 9e9 }) + '.' + Cookie.split('.')[1];
  assert.equal((await go('/', { headers: { Cookie: forged } })).passed, false);
});
test('잘못된 구글 토큰은 거절한다', async () => {
  const now = Math.floor(Date.now() / 1000);
  const bad = { 만료: { exp: now - 1 }, 다른앱: { aud: 'x' }, 발급자: { iss: 'evil' }, nonce: { nonce: 'Z' }, 미확인: { email_verified: false }, 명단밖: { email: 'z@gmail.com' }, 회사아님: { email: 'p@corp.kr' }, 다른회사: { email: 'p@corp.kr', hd: 'evil.kr' } };
  for (const [n, o] of Object.entries(bad)) { const r = await login(await sign(o)); assert.ok(r.status >= 400, n); assert.equal(r.headers.getSetCookie().length, 0, n); }
  assert.equal((await login(await sign({ email: 'p@corp.kr', hd: 'corp.kr' }))).status, 200);
  const t = await sign(), p = t.split('.');
  for (const x of ['', 'a.b.c', p[0] + '.' + b({ ...JSON.parse(Buffer.from(p[1], 'base64url')), email: 'p@corp.kr', hd: 'corp.kr' }) + '.' + p[2], b({ alg: 'none', kid: 'k1' }) + '.' + p[1] + '.', await sign({}, { kid: 'other' })]) assert.equal((await login(x)).status, 401);
  assert.equal((await login(t, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await login(t, { nonce: '' })).status, 401);
});
test('로그인 전에 주는 것은 아이콘뿐이고, 설정이 없으면 아이콘도 닫힌다', async () => {
  assert.equal((await go('/hub/icon-192.png')).passed, true);
  assert.equal((await go('/hub/icon-192.png', { e: env({ ALLOWED_EMAILS: '' }) })).res.status, 503);
});
test('사진만 보는 계정은 사진첩과 여행 앨범만 열린다', async () => {
  const e = env({ PHOTO_EMAILS: 'f@gmail.com' }), r = await login(await sign({ email: 'f@gmail.com' }), { e }); assert.equal(r.status, 200);
  const h = { ...html, Cookie: cookieOf(r) };
  for (const p of ['/hub/photobook/', '/hub/photobook/photos/a.jpg', '/hub/travel/trips.json']) assert.equal((await go(p, { e, headers: h })).passed, true, p);
  for (const p of ['/', '/hub/', '/money/', '/buza/index.html', '/hyonanest/', '/hub/photobook', '/hub/photobook/../index.html', '/hub/photobook/%2e%2e/index.html', '/hub/photobook/..%2f..%2fmoney/', '/hub/travel//..%5cmoney', '/hub/photobookx/']) { const x = await go(p, { e, headers: h }); assert.equal(x.passed, false, p); assert.equal(x.res.status, 403, p); }
  assert.equal((await go('/hub/photobook/', { headers: h })).passed, false);
});
test('하루가 지나면 기간을 늘리고, 30일이 지나면 막힌다', async () => {
  const Cookie = cookieOf(await login(await sign())), real = Date.now;
  try {
    Date.now = () => real() + 2 * 864e5; let r = await go('/hub/', { headers: { Cookie } }); assert.equal(r.passed, true); assert.match(r.res.headers.getSetCookie()[0], /^__Host-gate=.*HttpOnly; Secure/);
    Date.now = () => real() + 31 * 864e5; r = await go('/', { headers: { Cookie } }); assert.equal(r.passed, false);
  } finally { Date.now = real; }
});
test('로그인 화면의 스크립트가 문법에 맞다', async () => {
  const t = await (await go('/', { headers: html })).res.text();
  for (const m of t.matchAll(/<script nonce[^>]*>([^]*?)<\/script>/g)) new Function(m[1]);
});
