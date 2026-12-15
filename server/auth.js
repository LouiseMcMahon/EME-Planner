'use strict';
/* Sign-in for the hosted version: a backend-for-frontend in front of Amazon Cognito (authorization code flow with PKCE). The browser never sees a token:
 * they live in HttpOnly cookies (auth-cookies.js). Everything outside our code is injected, so it can be tested without AWS:
 *   createAuth({ origin, cognitoDomain, clientId, clientSecret, cookieKey, verifyId(token) -> claims, verifyAccess(token) -> claims, fetchFn, now })
 * Each method takes the plain request (routes.js) and returns { status, body, headers, cookies }.
 *   login() -> redirect to Cognito    callback() -> back from Cognito, sets the session    refresh() -> new tokens from the refresh cookie
 *   logout() -> revokes, clears, says where to sign out of Cognito    me() -> who is signed in    sessionUser() -> user id or a 401 */
const crypto = require('crypto');
const C = require('./auth-cookies.js');
const { httpError: err } = require('./errors.js');
const ACCESS_MAX = 900, REFRESH_MAX = 30 * 86400, PRE_MAX = 600, HANDOFF_MAX = 120, HANDOFF_NAME = 'eme-handoff';

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const redirect = (to, cookies) => ({ status: 302, body: '', headers: { Location: to }, cookies });
const json = (status, body, cookies) => ({ status, body, cookies });

// What both halves need: the clock, the call to Cognito's token endpoint, and the cookies for a signed-in session.
function context(cfg) {
  const now = cfg.now || Date.now, fetchFn = cfg.fetchFn || fetch;
  const basic = 'Basic ' + Buffer.from(cfg.clientId + ':' + cfg.clientSecret).toString('base64');
  async function tokenCall(path, params) {
    const r = await fetchFn(cfg.cognitoDomain + path, { method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic }, body: new URLSearchParams(params).toString() });
    return { ok: r.ok, json: await r.json().catch(() => ({})) };
  }
  // The cookies for a signed-in session, from Cognito's token reply.
  async function sessionCookies(t, refreshToken, idClaims) {
    await cfg.verifyAccess(t.access_token);
    const email = idClaims.email || '';
    return { email, cookies: [
      C.set(C.NAMES.access, t.access_token, Math.min(Number(t.expires_in) || ACCESS_MAX, ACCESS_MAX)),
      C.set(C.NAMES.refresh, C.seal(cfg.cookieKey, C.NAMES.refresh, refreshToken), REFRESH_MAX),
      C.set(C.NAMES.email, encodeURIComponent(email || ''), REFRESH_MAX)] };
  }
  const refreshToken = req => C.open(cfg.cookieKey, C.NAMES.refresh, C.parse(req.headers.cookie)[C.NAMES.refresh]);
  return { now, tokenCall, sessionCookies, refreshToken };
}

// Going to Cognito and coming back.
function signIn(cfg, x) {
  const redirectUri = cfg.origin + '/auth/callback';
  async function login() {
    const verifier = C.b64u(crypto.randomBytes(32)), state = C.b64u(crypto.randomBytes(16)), nonce = C.b64u(crypto.randomBytes(16));
    const pre = C.seal(cfg.cookieKey, C.NAMES.pre, JSON.stringify({ verifier, state, nonce, exp: x.now() + PRE_MAX * 1000 }));
    const q = new URLSearchParams({ response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri, scope: 'openid email', state, nonce,
      code_challenge: C.b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' });
    return redirect(cfg.cognitoDomain + '/oauth2/authorize?' + q, [C.set(C.NAMES.pre, pre, PRE_MAX, 'Lax')]);
  }
  async function exchange(code, pre) {
    const t = await x.tokenCall('/oauth2/token', { grant_type: 'authorization_code', client_id: cfg.clientId, code, redirect_uri: redirectUri, code_verifier: pre.verifier });
    if (!t.ok || !t.json.access_token || !t.json.id_token || !t.json.refresh_token) throw new Error('token exchange failed');
    const idClaims = await cfg.verifyId(t.json.id_token);
    if (!same(idClaims.nonce || '', pre.nonce)) throw new Error('nonce mismatch');
    return x.sessionCookies(t.json, t.json.refresh_token, idClaims);
  }
  const failed = why => redirect('/#signin=' + why, [C.clear(C.NAMES.pre)]);
  async function callback(req) {
    const q = req.query, raw = C.open(cfg.cookieKey, C.NAMES.pre, C.parse(req.headers.cookie)[C.NAMES.pre]);
    if (q.get('error')) return failed('denied');
    let pre; try { pre = JSON.parse(raw); } catch (e) { return failed('expired'); }
    if (!pre || pre.exp < x.now() || !q.get('code') || !same(q.get('state') || '', pre.state)) return failed('expired');
    try { return redirect('/', (await exchange(q.get('code'), pre)).cookies.concat(C.clear(C.NAMES.pre))); } catch (e) { return failed('failed'); }
  }
  return { login, callback };
}

// Staying signed in, signing out, and knowing who is calling.
function session(cfg, x) {
  async function refresh(req) {
    const rt = x.refreshToken(req);
    if (!rt) return json(401, { error: 'not signed in' }, C.clearAll());
    try {
      const t = await x.tokenCall('/oauth2/token', { grant_type: 'refresh_token', client_id: cfg.clientId, refresh_token: rt });
      if (!t.ok || !t.json.access_token) throw new Error('refresh refused');
      const s = await x.sessionCookies(t.json, t.json.refresh_token || rt, t.json.id_token ? await cfg.verifyId(t.json.id_token) : {});
      return json(200, { ok: true, signedIn: true, email: s.email }, s.cookies);
    } catch (e) { return json(401, { error: 'session ended' }, C.clearAll()); }
  }
  async function logout(req) {
    const rt = x.refreshToken(req);
    if (rt) await x.tokenCall('/oauth2/revoke', { token: rt, client_id: cfg.clientId }).catch(() => null);      // best effort: the cookies go either way
    const logoutUrl = cfg.cognitoDomain + '/logout?' + new URLSearchParams({ client_id: cfg.clientId, logout_uri: cfg.origin + '/' });
    return json(200, { ok: true, logoutUrl }, C.clearAll());
  }
  async function sessionClaims(req) {
    const at = C.parse(req.headers.cookie)[C.NAMES.access];
    if (!at) return null;
    try { return await cfg.verifyAccess(at); } catch (e) { return null; }
  }
  async function me(req) {
    const claims = await sessionClaims(req), jar = C.parse(req.headers.cookie);
    if (claims) return json(200, { signedIn: true, email: decodeURIComponent(jar[C.NAMES.email] || '') });
    return json(200, { signedIn: false, canRefresh: !!x.refreshToken(req) });
  }
  async function sessionUser(req) {
    const claims = await sessionClaims(req);
    if (!claims || !claims.sub) throw err(401, 'unauthorised');
    return claims.sub;
  }
  return { refresh, logout, me, sessionUser, sessionClaims };
}

// Signing a phone in from a QR code. seal(): a browser that is signed in gets its sign-in sealed for two minutes (the refresh token inside, encrypted with the
// cookie key, so neither the browser nor the database can read it). redeem(): the phone hands that back and gets its own session cookies.
// The sealed value is too long for a QR code, so the page stores it under a short code (routes.js) and only the code is shown.
function handoff(cfg, x, s) {
  const openSealed = b => { try { return JSON.parse(C.open(cfg.cookieKey, HANDOFF_NAME, typeof b.sealed === 'string' ? b.sealed : '')); } catch (e) { return null; } };
  const bad = () => json(400, { error: 'This QR code has run out or was already used. Show a new one.' });
  async function seal(req) {
    const claims = await s.sessionClaims(req), rt = x.refreshToken(req);
    if (!claims || !claims.sub || !rt) throw err(401, 'unauthorised');
    return json(200, { sealed: C.seal(cfg.cookieKey, HANDOFF_NAME, JSON.stringify({ rt, exp: x.now() + HANDOFF_MAX * 1000 })), expiresIn: HANDOFF_MAX });
  }
  async function redeem(req) {
    const h = openSealed(await req.json());
    if (!h || !h.rt || !(h.exp > x.now())) return bad();
    try {
      const t = await x.tokenCall('/oauth2/token', { grant_type: 'refresh_token', client_id: cfg.clientId, refresh_token: h.rt });
      if (!t.ok || !t.json.access_token) throw new Error('refresh refused');
      const out = await x.sessionCookies(t.json, t.json.refresh_token || h.rt, t.json.id_token ? await cfg.verifyId(t.json.id_token) : {});
      return json(200, { ok: true, signedIn: true, email: out.email }, out.cookies);
    } catch (e) { return bad(); }
  }
  return { handoffSeal: seal, handoffRedeem: redeem };
}

function createAuth(cfg) {
  const x = context(cfg);
  const s = session(cfg, x);
  return Object.assign({}, signIn(cfg, x), s, handoff(cfg, x, s));
}

// State-changing requests must come from our own page: a custom header (a cross-site form cannot set one) and, when the browser says, our own origin.
function csrfOk(req, origin) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  return req.headers['x-eme-request'] === '1' && req.headers.origin === origin;
}
module.exports = { createAuth, csrfOk };
