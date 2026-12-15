// server/auth.js + auth-cookies.js: the whole sign-in, against a fake Cognito (no network, no AWS).
const crypto = require('crypto');
const { createAuth, csrfOk } = require('../server/auth.js');
const C = require('../server/auth-cookies.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const KEY = crypto.randomBytes(32), ORIGIN = 'https://app.test', DOMAIN = 'https://eme.auth.eu-west-1.amazoncognito.com';
let clock = 1_000_000, calls = [], tokenReply, refreshReply, nextNonce;

const fetchFn = async (url, init) => {
  const body = Object.fromEntries(new URLSearchParams(init.body)), path = url.slice(DOMAIN.length);
  calls.push({ path, body, authorization: init.headers.Authorization });
  if (path === '/oauth2/revoke') return { ok: true, json: async () => ({}) };
  const reply = body.grant_type === 'refresh_token' ? refreshReply : tokenReply;
  return { ok: reply.ok, json: async () => reply.json };
};
const verifyId = async t => { if (t !== 'ID') throw new Error('bad id token'); return { email: 'amy@example.com', nonce: nextNonce(), sub: 'u1' }; };
const verifyAccess = async t => { if (!/^AT/.test(t)) throw new Error('bad access token'); return { sub: 'user-1', token_use: 'access' }; };
const auth = createAuth({ origin: ORIGIN, cognitoDomain: DOMAIN, clientId: 'cid', clientSecret: 'sec', cookieKey: KEY, verifyId, verifyAccess, fetchFn, now: () => clock });

const reqOf = (method, path, { query = '', cookies = [], headers = {}, body = {} } = {}) => ({ method, path, query: new URLSearchParams(query), headers: Object.assign({ cookie: cookies.join('; ') }, headers), json: async () => body });
const jar = cookies => cookies.filter(c => !/Max-Age=0/.test(c)).map(c => c.split(';')[0]);
const named = (cookies, name) => cookies.find(c => c.startsWith(name + '='));
const loginState = async () => {
  const r = await auth.login(), url = new URL(r.headers.Location), pre = named(r.cookies, C.NAMES.pre);
  return { r, url, state: url.searchParams.get('state'), nonce: url.searchParams.get('nonce'), pre };
};
const good = () => { tokenReply = { ok: true, json: { id_token: 'ID', access_token: 'AT1', refresh_token: 'RT1', expires_in: 3600 } }; };

async function loginStep() {
  const { r, url, pre } = await loginState(), q = url.searchParams;
  check('login redirects to Cognito with PKCE, state and nonce', all(r.status === 302, url.origin === DOMAIN, url.pathname === '/oauth2/authorize', q.get('response_type') === 'code',
    q.get('client_id') === 'cid', q.get('redirect_uri') === ORIGIN + '/auth/callback', q.get('code_challenge_method') === 'S256', q.get('code_challenge').length === 43, q.get('state').length >= 20, q.get('nonce').length >= 20));
  check('the sign-in cookie is __Host-, HttpOnly, Secure, Lax (it must survive the return from Cognito), 10 min', all(pre.startsWith('__Host-eme_pre='), /; Path=\/;/.test(pre),
    /Secure/.test(pre), /HttpOnly/.test(pre), /SameSite=Lax/.test(pre), /Max-Age=600/.test(pre), !/Domain=/.test(pre)));
  check('the sign-in cookie is encrypted: no verifier, state or nonce in the clear', !pre.includes(q.get('state')) && !pre.includes(q.get('nonce')));
  const a = await loginState(), b = await loginState();
  check('every sign-in gets a new state', a.state !== b.state && a.nonce !== b.nonce);
}

async function callbackStep() {
  good(); calls = [];
  const { url, state, nonce, pre } = await loginState(); nextNonce = () => nonce;
  const r = await auth.callback(reqOf('GET', '/auth/callback', { query: 'code=CODE&state=' + state, cookies: [pre.split(';')[0]] }));
  const ex = calls[0];
  check('the code is exchanged with the PKCE verifier and the client secret', all(ex.path === '/oauth2/token', ex.body.grant_type === 'authorization_code', ex.body.code === 'CODE',
    ex.body.redirect_uri === ORIGIN + '/auth/callback', ex.body.code_verifier.length >= 43, ex.authorization === 'Basic ' + Buffer.from('cid:sec').toString('base64')));
  check('the verifier sent matches the challenge in the login URL', C.b64u(crypto.createHash('sha256').update(ex.body.code_verifier).digest()) === url.searchParams.get('code_challenge'));
  const at = named(r.cookies, C.NAMES.access), rt = named(r.cookies, C.NAMES.refresh);
  check('sign-in sets the session and goes to the app', all(r.status === 302, r.headers.Location === '/', at.startsWith('__Host-eme_at=AT1;'), !!rt, !!named(r.cookies, C.NAMES.email)));
  check('every session cookie is HttpOnly, Secure, SameSite=Strict, Path=/, no Domain', r.cookies.filter(c => !/Max-Age=0/.test(c)).every(c => all(/HttpOnly/.test(c), /Secure/.test(c), /SameSite=Strict/.test(c), /Path=\//.test(c), !/Domain=/.test(c))));
  check('access cookie lives 15 min, refresh 30 days', all(/Max-Age=900/.test(at), /Max-Age=2592000/.test(rt)));
  check('the refresh token is encrypted in its cookie', !rt.includes('RT1') && C.open(KEY, C.NAMES.refresh, rt.split(';')[0].split('=')[1]) === 'RT1');
  check('the sign-in cookie is cleared afterwards', /Max-Age=0/.test(named(r.cookies, C.NAMES.pre)));
}

async function callbackFailures() {
  good();
  const fresh = async () => { const s = await loginState(); nextNonce = () => s.nonce; return s; };
  const run = (s, query, cookie) => auth.callback(reqOf('GET', '/auth/callback', { query, cookies: cookie === undefined ? [s.pre.split(';')[0]] : cookie }));
  const noSession = r => r.status === 302 && r.headers.Location.startsWith('/#signin=') && !named(r.cookies, C.NAMES.access) && !named(r.cookies, C.NAMES.refresh);
  let s = await fresh();
  check('a wrong state is refused (no session)', noSession(await run(s, 'code=C&state=wrong')));
  check('no sign-in cookie (an attacker\'s link) is refused', noSession(await run(s, 'code=C&state=' + s.state, [])));
  check('a missing code is refused', noSession(await run(s, 'state=' + s.state)));
  check('Cognito saying "access_denied" is refused', (await run(s, 'error=access_denied&state=' + s.state)).headers.Location === '/#signin=denied');
  const cookie = s.pre.split(';')[0], tampered = cookie.slice(0, -3) + (cookie.endsWith('AAA') ? 'BBB' : 'AAA');
  check('a changed sign-in cookie is refused', noSession(await run(s, 'code=C&state=' + s.state, [tampered])));
  const rtValue = C.seal(KEY, C.NAMES.refresh, JSON.stringify({ state: s.state, exp: clock + 99999 }));
  check('a cookie sealed for another purpose is refused', noSession(await run(s, 'code=C&state=' + s.state, [C.NAMES.pre + '=' + rtValue])));
  clock += 601_000;
  check('an old sign-in (over 10 min) is refused', (await run(s, 'code=C&state=' + s.state)).headers.Location === '/#signin=expired');
  clock -= 601_000; s = await fresh(); nextNonce = () => 'someone-elses-nonce';
  check('an ID token with the wrong nonce is refused', (await run(s, 'code=C&state=' + s.state)).headers.Location === '/#signin=failed');
  s = await fresh(); tokenReply = { ok: false, json: { error: 'invalid_grant' } };
  const failedRes = await run(s, 'code=C&state=' + s.state);
  check('a refused code exchange is refused, with a generic message', all(noSession(failedRes), failedRes.headers.Location === '/#signin=failed'));
  tokenReply = { ok: true, json: { id_token: 'FORGED', access_token: 'AT1', refresh_token: 'RT1' } }; s = await fresh();
  check('a token that fails verification is refused', noSession(await run(s, 'code=C&state=' + s.state)));
}

async function replay() {
  good();
  const s = await loginState(); nextNonce = () => s.nonce;
  const q = 'code=C&state=' + s.state, first = await auth.callback(reqOf('GET', '/auth/callback', { query: q, cookies: [s.pre.split(';')[0]] }));
  const again = await auth.callback(reqOf('GET', '/auth/callback', { query: q, cookies: [] }));
  check('the sign-in worked once, and replaying the link without the cookie does not', all(!!named(first.cookies, C.NAMES.access), again.headers.Location === '/#signin=expired', !named(again.cookies, C.NAMES.access)));
}

async function sessionSteps() {
  good(); const s = await loginState(); nextNonce = () => s.nonce;
  const cb = await auth.callback(reqOf('GET', '/auth/callback', { query: 'code=C&state=' + s.state, cookies: [s.pre.split(';')[0]] }));
  const cookies = jar(cb.cookies);
  let r = await auth.me(reqOf('GET', '/auth/me', { cookies }));
  check('me: signed in, with the email', all(r.body.signedIn === true, r.body.email === 'amy@example.com'));
  check('sessionUser is the verified sub', (await auth.sessionUser(reqOf('GET', '/api/state', { cookies }))) === 'user-1');
  let err; try { await auth.sessionUser(reqOf('GET', '/api/state', { cookies: ['__Host-eme_at=forged'] })); } catch (e) { err = e; }
  check('a forged access cookie is a 401', err && err.status === 401);
  try { await auth.sessionUser(reqOf('GET', '/api/state')); err = null; } catch (e) { err = e; }
  check('no cookie is a 401', err && err.status === 401);
  r = await auth.me(reqOf('GET', '/auth/me', { cookies: cookies.filter(c => !c.startsWith(C.NAMES.access)) }));
  check('me: with only the refresh cookie says to refresh', all(r.body.signedIn === false, r.body.canRefresh === true));
  r = await auth.me(reqOf('GET', '/auth/me'));
  check('me: signed out', all(r.body.signedIn === false, r.body.canRefresh === false));
  return cookies;
}

// Signing a phone in from a QR code: the signed-in browser gets its sign-in sealed, the phone hands it back and gets its own cookies.
async function handoffSteps(cookies) {
  let r = await auth.handoffSeal(reqOf('POST', '/auth/handoff/seal', { cookies }));
  const sealed = r.body.sealed;
  check('seal: a signed-in browser gets a sealed sign-in that lasts two minutes', all(r.status === 200, r.body.expiresIn === 120, typeof sealed === 'string', !r.cookies));
  check('the sealed sign-in hides the refresh token', !Buffer.from(sealed, 'base64url').toString('latin1').includes('RT1') && !sealed.includes('RT1'));
  const open = JSON.parse(C.open(KEY, 'eme-handoff', sealed));
  check('it holds the refresh token and an expiry 120 s from now', all(open.rt === 'RT1', open.exp === clock + 120000));
  check('it cannot be pasted in as a cookie', C.open(KEY, C.NAMES.refresh, sealed) === null);
  const refused = async (req, fn = auth.handoffSeal) => { try { await fn(req); return null; } catch (e) { return e.status; } };
  check('seal: no cookies -> 401', (await refused(reqOf('POST', '/auth/handoff/seal'))) === 401);
  check('seal: a forged access cookie -> 401', (await refused(reqOf('POST', '/auth/handoff/seal', { cookies: ['__Host-eme_at=forged', cookies.find(c => c.startsWith(C.NAMES.refresh))] }))) === 401);
  check('seal: with only the refresh cookie (access ran out) -> 401', (await refused(reqOf('POST', '/auth/handoff/seal', { cookies: cookies.filter(c => !c.startsWith(C.NAMES.access)) }))) === 401);
  check('seal: with no refresh cookie -> 401', (await refused(reqOf('POST', '/auth/handoff/seal', { cookies: cookies.filter(c => !c.startsWith(C.NAMES.refresh)) }))) === 401);
  refreshReply = { ok: true, json: { id_token: 'ID', access_token: 'AT9', expires_in: 3600 } }; calls = [];
  r = await auth.handoffRedeem(reqOf('POST', '/auth/handoff/redeem', { body: { sealed } }));
  check('redeem: the phone gets its own session cookies', all(r.status === 200, r.body.signedIn === true, r.body.email === 'amy@example.com', named(r.cookies, C.NAMES.access).startsWith('__Host-eme_at=AT9;'),
    C.open(KEY, C.NAMES.refresh, named(r.cookies, C.NAMES.refresh).split(';')[0].split('=')[1]) === 'RT1', calls[0].body.refresh_token === 'RT1'));
  clock += 119000;
  r = await auth.handoffRedeem(reqOf('POST', '/auth/handoff/redeem', { body: { sealed } }));
  check('redeem: still works just before it runs out', r.status === 200);
  clock += 1000;
  r = await auth.handoffRedeem(reqOf('POST', '/auth/handoff/redeem', { body: { sealed } }));
  check('redeem: after two minutes -> 400 with no cookies', all(r.status === 400, /run out/.test(r.body.error), !r.cookies));
  clock -= 120000;
  for (const [what, body] of [['nothing', {}], ['a number', { sealed: 5 }], ['garbage', { sealed: 'abc' }], ['a refresh cookie', { sealed: C.seal(KEY, C.NAMES.refresh, 'RT1') }],
    ['another cookie key', { sealed: C.seal(crypto.randomBytes(32), 'eme-handoff', JSON.stringify({ rt: 'RT1', exp: clock + 5000 })) }], ['no token', { sealed: C.seal(KEY, 'eme-handoff', JSON.stringify({ exp: clock + 5000 })) }],
    ['not JSON', { sealed: C.seal(KEY, 'eme-handoff', 'x') }]]) {
    r = await auth.handoffRedeem(reqOf('POST', '/auth/handoff/redeem', { body }));
    check('redeem: ' + what + ' -> 400, no cookies', all(r.status === 400, !r.cookies));
  }
  refreshReply = { ok: false, json: { error: 'invalid_grant' } };
  r = await auth.handoffRedeem(reqOf('POST', '/auth/handoff/redeem', { body: { sealed } }));
  check('redeem: a refresh token Cognito no longer accepts (signed out meanwhile) -> 400, no cookies', all(r.status === 400, !r.cookies));
}

async function refreshAndLogout(cookies) {
  refreshReply = { ok: true, json: { id_token: 'ID', access_token: 'AT2', expires_in: 3600 } }; calls = [];
  let r = await auth.refresh(reqOf('POST', '/auth/refresh', { cookies }));
  const rt = C.parse(cookies.join('; '))[C.NAMES.refresh];
  check('refresh uses the refresh cookie and sets a new access cookie', all(r.status === 200, calls[0].body.refresh_token === 'RT1', named(r.cookies, C.NAMES.access).startsWith('__Host-eme_at=AT2;')));
  check('without a rotated token the same refresh cookie stays valid', C.open(KEY, C.NAMES.refresh, named(r.cookies, C.NAMES.refresh).split(';')[0].split('=')[1]) === 'RT1' && !!rt);
  refreshReply = { ok: true, json: { id_token: 'ID', access_token: 'AT3', refresh_token: 'RT2', expires_in: 3600 } };
  r = await auth.refresh(reqOf('POST', '/auth/refresh', { cookies }));
  check('a rotated refresh token replaces the old one', C.open(KEY, C.NAMES.refresh, named(r.cookies, C.NAMES.refresh).split(';')[0].split('=')[1]) === 'RT2');
  refreshReply = { ok: false, json: { error: 'invalid_grant' } };
  r = await auth.refresh(reqOf('POST', '/auth/refresh', { cookies }));
  check('a refused refresh signs the user out (401, all cookies cleared)', all(r.status === 401, r.cookies.length === 4, r.cookies.every(c => /Max-Age=0/.test(c))));
  r = await auth.refresh(reqOf('POST', '/auth/refresh'));
  check('refresh with no cookie is a 401', r.status === 401);
  calls = []; r = await auth.logout(reqOf('POST', '/auth/logout', { cookies }));
  check('logout revokes the refresh token at Cognito', all(calls[0].path === '/oauth2/revoke', calls[0].body.token === 'RT1'));
  check('logout clears every cookie and says where to sign out of Cognito', all(r.cookies.length === 4, r.cookies.every(c => /Max-Age=0/.test(c)),
    r.body.logoutUrl === DOMAIN + '/logout?client_id=cid&logout_uri=' + encodeURIComponent(ORIGIN + '/')));
}

function csrfAndCookies() {
  const post = h => ({ method: 'POST', headers: h });
  check('csrf: reading is always allowed', all(csrfOk({ method: 'GET', headers: {} }, ORIGIN), csrfOk({ method: 'HEAD', headers: {} }, ORIGIN)));
  check('csrf: a change needs the header and our origin', all(csrfOk(post({ 'x-eme-request': '1', origin: ORIGIN }), ORIGIN), !csrfOk(post({ origin: ORIGIN }), ORIGIN),
    !csrfOk(post({ 'x-eme-request': '1' }), ORIGIN), !csrfOk(post({ 'x-eme-request': '1', origin: 'https://evil.example' }), ORIGIN), !csrfOk(post({ 'x-eme-request': 'yes', origin: ORIGIN }), ORIGIN)));
  const sealed = C.seal(KEY, 'a', 'hello');
  check('cookie encryption round trip', all(C.open(KEY, 'a', sealed) === 'hello', C.seal(KEY, 'a', 'hello') !== sealed));
  check('wrong key, wrong name, short or garbage values open to nothing', all(C.open(crypto.randomBytes(32), 'a', sealed) === null, C.open(KEY, 'b', sealed) === null, C.open(KEY, 'a', 'abc') === null, C.open(KEY, 'a', undefined) === null));
  check('cookies parse, ignoring junk', all(C.parse('a=1; b=2=3; junk; =x').a === '1', C.parse('a=1; b=2=3').b === '2=3', Object.keys(C.parse('junk')).length === 0, Object.keys(C.parse(undefined)).length === 0));
}

(async () => {
  await loginStep(); await callbackStep(); await callbackFailures(); await replay();
  const jarOfCookies = await sessionSteps(); await handoffSteps(jarOfCookies); await refreshAndLogout(jarOfCookies); csrfAndCookies();
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All sign-in tests passed');
})().catch(e => { console.error(e); process.exit(1); });
