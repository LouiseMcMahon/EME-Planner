// server/lambda.js: API Gateway events in, the same API out, with a different (fake) signed-in user per request. Uses the file store in a throwaway folder.
const fs = require('fs'), os = require('os'), path = require('path');
const { createLambdaHandler } = require('../server/lambda.js');
const { createFsStore } = require('../server/store-fs.js');
const { httpError } = require('../server/errors.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-lambda-'));
const stores = {};
const store = { dataset: async (uid, sandbox) => (stores[uid] = stores[uid] || createFsStore(path.join(dir, uid))).dataset(sandbox) };
let ionoCalls = 0;
const ORIGIN = 'https://app.test';
const sessionUser = async req => { const m = /^session (\w+)$/.exec(req.headers.authorization || ''); if (!m) throw httpError(401, 'unauthorised'); return m[1]; };
const auth = { sessionUser, me: async () => ({ status: 200, body: { signedIn: false } }) };
const qrz = { configured: () => false, lookup: async () => { throw httpError(503, 'off'); } };
const handler = createLambdaHandler({ auth, origin: ORIGIN, store, qrz, iono: async () => { ionoCalls++; return { maps: [] }; } });
const asText = body => (typeof body === 'string' ? body : JSON.stringify(body));
const ev = (method, p, { user, body, b64, headers, qs } = {}) => ({ requestContext: { http: { method } }, rawPath: p, rawQueryString: qs || '',
  headers: Object.assign({ Authorization: user ? 'session ' + user : undefined }, method === 'GET' ? {} : { 'X-EME-Request': '1', Origin: ORIGIN }, headers),
  body: body === undefined ? undefined : (b64 ? Buffer.from(body).toString('base64') : asText(body)), isBase64Encoded: !!b64 });
const j = r => JSON.parse(r.body);
const horizon = { bin: 30, el: new Array(12).fill(5) };
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250]);

async function publicAndAuth() {
  let r = await handler(ev('GET', '/api/ping'));
  check('ping needs no sign-in', all(r.statusCode === 200, j(r).service === 'eme-planner', r.headers['Cache-Control'] === 'no-store'));
  r = await handler(ev('GET', '/api/state'));
  check('state without a user -> 401', all(r.statusCode === 401, j(r).error === 'unauthorised'));
  r = await handler(ev('GET', '/api/ionosphere'));
  check('ionosphere maps are public (guests can use them)', all(r.statusCode === 200, ionoCalls === 1));
  r = await handler(ev('POST', '/api/event', { body: { name: 'page_view' } }));
  check('a usage count needs no sign-in (guests are counted too)', r.statusCode === 202);
  r = await handler(ev('POST', '/api/event', { body: { name: 'who_is_this' } }));
  check('an event that is not on the list -> 400', r.statusCode === 400);
  r = await handler(ev('POST', '/api/event', { body: { name: 'page_view' }, headers: { Origin: 'https://evil.test' } }));
  check('a count from another site is refused like every other write', r.statusCode === 403);
  r = await handler(ev('GET', '/api/nope', { user: 'alice' }));
  check('unknown path -> 404', r.statusCode === 404);
  r = await handler(ev('GET', '/api/qrz', { user: 'alice', qs: 'call=G4ABC' }));
  check('errors from other parts keep their status', r.statusCode === 503);
}

async function stateGroup() {
  let r = await handler(ev('PUT', '/api/state', { user: 'alice', body: { ifRev: 0, data: { lat: 52, lon: -1, horizon } } }));
  check('signed-in user saves state', all(r.statusCode === 200, j(r).rev === 1));
  r = await handler(ev('GET', '/api/state', { user: 'bob' }));
  check('another user sees none of it', all(r.statusCode === 200, j(r).rev === 0, j(r).data === null));
  r = await handler(ev('PUT', '/api/state', { user: 'alice', body: { ifRev: 0, data: { lat: 1 } } }));
  check('stale revision -> 409 with the current state', all(r.statusCode === 409, j(r).current.rev === 1));
  r = await handler(ev('PUT', '/api/state', { user: 'alice', body: '{not json' }));
  check('invalid JSON -> 400', all(r.statusCode === 400, j(r).error === 'invalid JSON'));
  r = await handler(ev('PUT', '/api/state', { user: 'alice', body: { ifRev: 1, data: { pad: 'x'.repeat(1.2 * 1024 * 1024) } } }));
  check('oversize JSON -> 413', r.statusCode === 413);
  r = await handler(ev('GET', '/api/state', { user: 'alice', headers: { 'X-EME-Sandbox': '1' } }));
  check('mixed-case sandbox header gives the user a separate dataset', all(r.statusCode === 200, j(r).rev === 0));
}

async function scanGroup() {
  let r = await handler(ev('POST', '/api/scans', { user: 'alice', body: { label: 'Winter', source: 'scan', ...horizon } }));
  const id = j(r).id;
  check('scan created (201)', all(r.statusCode === 201, /^[a-z0-9]+$/.test(id)));
  r = await handler(ev('GET', '/api/scans', { user: 'bob' }));
  check('other user lists no scans', all(r.statusCode === 200, j(r).length === 0));
  r = await handler(ev('GET', '/api/scans/' + id, { user: 'bob' }));
  check('other user cannot read the scan', r.statusCode === 404);
}

async function photoGroup() {
  let r = await handler(ev('PUT', '/api/photos/p1', { user: 'alice', body: jpg, b64: true }));
  check('binary photo upload (base64 body)', all(r.statusCode === 200, j(r).bytes === jpg.length));
  r = await handler(ev('GET', '/api/photos/p1', { user: 'alice' }));
  check('photo comes back as base64 image/jpeg, same bytes', all(r.statusCode === 200, r.isBase64Encoded, r.headers['Content-Type'] === 'image/jpeg', Buffer.from(r.body, 'base64').equals(jpg)));
  r = await handler(ev('GET', '/api/photos/p1', { user: 'bob' }));
  check('other user cannot read the photo', r.statusCode === 404);
  r = await handler(ev('PUT', '/api/photos/p2', { user: 'alice', body: Buffer.concat([jpg, Buffer.alloc(5 * 1024 * 1024)]), b64: true }));
  check('oversize photo -> 413', r.statusCode === 413);
  r = await handler(ev('PUT', '/api/photos/p3', { user: 'alice', body: '<html>', b64: true }));
  check('non-JPEG -> 400', r.statusCode === 400);
}

async function csrf() {
  const bare = { requestContext: { http: { method: 'PUT' } }, rawPath: '/api/state', headers: { Authorization: 'session alice' }, body: JSON.stringify({ ifRev: 1, data: { lat: 5 } }) };
  let r = await handler(bare);
  check('a change without the X-EME-Request header is refused (403)', all(r.statusCode === 403, j(r).error === 'cross-site request refused'));
  r = await handler(Object.assign({}, bare, { headers: Object.assign({ 'X-EME-Request': '1' }, bare.headers) }));
  check('a change without an Origin is refused', r.statusCode === 403);
  r = await handler(Object.assign({}, bare, { headers: Object.assign({ 'X-EME-Request': '1', Origin: 'https://evil.example' }, bare.headers) }));
  check('a change from another origin is refused', r.statusCode === 403);
  r = await handler(Object.assign({}, bare, { requestContext: { http: { method: 'GET' } }, body: undefined }));
  check('reading needs no CSRF header', r.statusCode === 200);
  r = await handler(ev('GET', '/auth/me'));
  check('/auth/me is answered by the auth module', all(r.statusCode === 200, j(r).signedIn === false));
  r = await handler(ev('GET', '/auth/unknown'));
  check('unknown /auth path -> 404', r.statusCode === 404);
  r = await handler(ev('POST', '/auth/me'));
  check('a route with the wrong method -> 404', r.statusCode === 404);
}

async function sandboxAndErrors() {
  let r = await handler(ev('DELETE', '/api/sandbox', { user: 'alice', headers: { 'x-eme-sandbox': '1' } }));
  check('sandbox reset works only for the sandbox', r.statusCode === 200);
  r = await handler(ev('DELETE', '/api/sandbox', { user: 'alice' }));
  check('reset of the real dataset refused', r.statusCode === 400);
  const crash = createLambdaHandler({ auth: { sessionUser: () => { throw new Error('boom'); } }, origin: ORIGIN, store, qrz: {}, iono: async () => ({}) });
  const logged = console.error; let seen = ''; console.error = (...a) => { seen += a.join(' '); };
  r = await crash(ev('GET', '/api/state', { user: 'alice' })); console.error = logged;
  check('unexpected error -> 500 with no detail leaked', all(r.statusCode === 500, j(r).error === 'server error', !r.body.includes('boom'), seen.includes('boom')));
}

// Phone sign-in by QR code: the API keeps the sealed sign-in under a short code (a fake store here) and hands it over once, without a sign-in.
async function handoffGroup() {
  const rows = new Map(), crypto = require('crypto');
  const hStore = { dataset: async uid => Object.assign({}, await store.dataset(uid), { putHandoff: async h => { rows.set(h.codeHash, h); } }), takeHandoff: async hash => { const r = rows.get(hash); rows.delete(hash); return r ? r.sealed : null; } };
  const authH = Object.assign({}, auth, { handoffSeal: async () => ({ status: 200, body: { sealed: 'S'.repeat(40), expiresIn: 120 } }), handoffRedeem: async () => ({ status: 200, body: { ok: true } }) });
  const h = createLambdaHandler({ auth: authH, origin: ORIGIN, store: hStore, qrz, iono: async () => ({}) });
  const sealed = 'A'.repeat(300);
  let r = await h(ev('POST', '/api/handoff', { body: { sealed } }));
  check('handoff: making a code needs a sign-in', r.statusCode === 401);
  r = await h(ev('POST', '/api/handoff', { user: 'alice', body: { sealed } }));
  const code = j(r).code;
  check('handoff: a short random code, valid for 120 s, and only its hash is kept', all(r.statusCode === 200, /^[A-Za-z0-9_-]{22}$/.test(code), j(r).expiresIn === 120,
    rows.size === 1, rows.has(crypto.createHash('sha256').update(code).digest('hex')), !rows.has(code), Math.abs([...rows.values()][0].expiresAt - Date.now() - 120000) < 5000));
  for (const bad of [{}, { sealed: 5 }, { sealed: 'short' }, { sealed: 'x'.repeat(8001) }, { sealed: 'has space ' + 'a'.repeat(30) }]) {
    r = await h(ev('POST', '/api/handoff', { user: 'alice', body: bad }));
    check('handoff: a bad sealed value -> 400 (' + JSON.stringify(bad).slice(0, 20) + ')', r.statusCode === 400);
  }
  r = await h(ev('GET', '/api/handoff', { user: 'alice' }));
  check('handoff: only POST', r.statusCode === 404);
  r = await h(ev('POST', '/api/handoff/take', { body: { code } }));
  check('handoff: the phone takes the sealed sign-in with no sign-in, once', all(r.statusCode === 200, j(r).sealed === sealed));
  r = await h(ev('POST', '/api/handoff/take', { body: { code } }));
  check('handoff: a second take -> 404 with a plain message', all(r.statusCode === 404, /run out or was already used/.test(j(r).error)));
  for (const bad of [{}, { code: 5 }, { code: 'short' }, { code: code + 'x' }]) {
    r = await h(ev('POST', '/api/handoff/take', { body: bad }));
    check('handoff: a bad code -> 400', r.statusCode === 400);
  }
  r = await h(ev('POST', '/api/handoff/take', { body: { code }, headers: { 'X-EME-Request': '', Origin: 'https://evil.example' } }));
  check('handoff: taking is refused from another site', r.statusCode === 403);
  r = await h(ev('POST', '/auth/handoff/seal', { user: 'alice' }));
  check('handoff: /auth/handoff/seal and /redeem are routed to the sign-in service', all(r.statusCode === 200, j(r).sealed.length === 40, (await h(ev('POST', '/auth/handoff/redeem', { body: {} }))).statusCode === 200));
  r = await handler(ev('POST', '/api/handoff/take', { body: { code } }));
  check('handoff: a server without it (no takeHandoff) answers -> 401 (no public route)', r.statusCode === 401);
  r = await handler(ev('POST', '/api/handoff', { user: 'alice', body: { sealed } }));
  check('handoff: a store without it -> 501', r.statusCode === 501);
}

(async () => {
  await handoffGroup(); await publicAndAuth(); await stateGroup(); await scanGroup(); await photoGroup(); await csrf(); await sandboxAndErrors();
  fs.rmSync(dir, { recursive: true, force: true });
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All Lambda tests passed');
})().catch(e => { console.error(e); process.exit(1); });
