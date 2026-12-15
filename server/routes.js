'use strict';
/* The API, independent of how it is served. Used by the local HTTP server (server.js) and, later, the AWS Lambda entry.
 *
 * createApi({ authorise, qrz, iono, publicIonosphere, ping, deleteAccount }) returns handle(req) -> { status, body, headers }.
 *   req:       { method, path, query (URLSearchParams), headers (lower-case names), json() -> Promise<object>, raw(limit) -> Promise<Buffer> }
 *   authorise: (req) -> the caller's dataset store (store-fs.js describes the interface); throws a 401/429 error when the caller is not allowed
 *   qrz:       { lookup(call, creds), verify(creds) }    iono: () -> Promise<ionosphere maps>
 *   publicIonosphere: answer GET /api/ionosphere without signing in (the hosted version: it is global public data, so guests can use the Faraday estimate)
 *   ping:      extra fields for GET /api/ping, e.g. { auth: 'session' } so the page knows to sign in with cookies instead of a token
 *   deleteAccount: async (D) => ..., enables DELETE /api/account (the hosted version)
 *   findShare: async (code) => { share, state } or null, enables GET /api/shared/<code> without signing in (the page someone shared, see share.js)
 *   events:    { record({ name, addr, ua }) } counts POST /api/event (the hosted version; without it the route accepts and discards the count)
 * The QRZ login is the signed-in user's own: D.getQrzCreds() / putQrzCreds() / deleteQrzCreds().
 * A body that is an object is sent as JSON; a Buffer is sent as is. Errors carry .status (errors.js). */
const crypto = require('crypto');
const { validHorizon, validState, isObj, finite } = require('./validate.js');
const { httpError: err } = require('./errors.js');
const Share = require('./share.js');
const Analytics = require('../js/analytics.js');
const HANDOFF_SECONDS = 120, SEALED = /^[A-Za-z0-9_-]{20,8000}$/, CODE = /^[A-Za-z0-9_-]{22}$/;
const MAX_SCANS = 500, MAX_PHOTO = 4 * 1024 * 1024, MAX_PHOTOS = 300;
const CALLSIGN = /^[A-Z0-9]{1,4}\/?[A-Z0-9]{1,8}(\/[A-Z0-9]{1,4})?$/;

const ok = (body, status = 200, headers) => ({ status, body, headers });
// Runs the handler for the request's method; any other method is refused.
const byMethod = (ctx, handlers) => {
  if (!Object.hasOwn(handlers, ctx.req.method)) throw err(405, 'method not allowed');
  return handlers[ctx.req.method](ctx);
};

const arrOrNull = v => (Array.isArray(v) ? v : null);
const objOrNull = v => (isObj(v) ? v : null);
const numOrNull = v => (finite(v) ? v : null);
// The stored form of an uploaded scan: only known fields, with anything of the wrong type replaced by null.
function scanRecord(id, b) {
  return { id, createdAt: new Date().toISOString(), label: String(b.label || 'Untitled').slice(0, 80),
    source: ['scan', 'photo', 'manual'].includes(b.source) ? b.source : 'manual', bin: b.bin, el: b.el,
    ty: arrOrNull(b.ty), dp: arrOrNull(b.dp), tq: arrOrNull(b.tq), photo: objOrNull(b.photo), lat: numOrNull(b.lat), lon: numOrNull(b.lon), meta: objOrNull(b.meta) };
}
// What the scan list shows, newest first.
const scanSummaries = scans => scans.map(s => ({ id: s.id, createdAt: s.createdAt, label: s.label, source: s.source, bin: s.bin, maxEl: Math.max(0, ...s.el), lat: s.lat, lon: s.lon }))
  .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
const isJpeg = buf => buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

async function putState({ req, D }) {
  const body = await req.json();
  if (!Number.isInteger(body.ifRev)) throw err(400, 'ifRev (integer) required');
  const bad = validState(body.data); if (bad) throw err(400, bad);
  const r = await D.putState(body.ifRev, body.data);
  return r.conflict ? ok({ error: 'revision conflict', current: r.conflict }, 409) : ok(r);
}
const routeState = ctx => byMethod(ctx, { GET: async ({ D }) => ok(await D.getState()), PUT: putState });

async function postScan({ req, D }) {
  const b = await req.json();
  if (!validHorizon({ bin: b.bin, el: b.el, ty: b.ty, dp: b.dp, tq: b.tq, photo: b.photo })) throw err(400, 'bad horizon');
  if (await D.scanCount() >= MAX_SCANS) throw err(409, 'too many saved scans, delete some');
  const scan = scanRecord(newId(), b);
  await D.addScan(scan);
  return ok({ id: scan.id, createdAt: scan.createdAt }, 201);
}
const routeScans = ctx => byMethod(ctx, { GET: async ({ D }) => ok(scanSummaries(await D.listScans())), POST: postScan });
async function routeScan(ctx) {
  const scan = await ctx.D.getScan(ctx.m[1]);
  if (!scan) throw err(404, 'not found');
  return byMethod(ctx, { GET: () => ok(scan), DELETE: async ({ D, m }) => { await D.deleteScan(m[1]); return ok({ ok: true }); } });
}

// Panorama photos taken during a live scan: raw JPEG bytes, stored beside the scans. Only valid JPEGs are accepted.
async function putPhoto({ req, D, m }) {
  if (!await D.hasPhoto(m[1]) && await D.photoCount() >= MAX_PHOTOS) throw err(409, 'too many stored photos');
  const buf = await req.raw(MAX_PHOTO);
  if (!isJpeg(buf)) throw err(400, 'not a JPEG');
  await D.putPhoto(m[1], buf);
  return ok({ ok: true, bytes: buf.length });
}
async function routePhoto(ctx) {
  if (ctx.req.method !== 'PUT' && !await ctx.D.hasPhoto(ctx.m[1])) throw err(404, 'not found');
  return byMethod(ctx, {
    PUT: putPhoto,
    GET: async ({ D, m }) => ok(await D.getPhoto(m[1]), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }),
    DELETE: async ({ D, m }) => { await D.deletePhoto(m[1]); return ok({ ok: true }); },
  });
}
async function routeSandboxReset({ D }) {
  if (!D.sandbox) throw err(400, 'only valid with the sandbox header');
  await D.reset();
  return ok({ ok: true });
}

// The signed-in owner's shareable sked page (one per dataset). Saving again keeps the same link; deleting it stops sharing.
async function putShare({ req, D }) {
  const o = Share.readOptions(await req.json());
  if (o.error) throw err(400, o.error);
  return ok({ share: await D.putShare(o) });
}
const routeShare = ctx => byMethod(ctx, {
  GET: async ({ D }) => ok({ share: await D.getShare() }),
  PUT: putShare,
  DELETE: async ({ D }) => { await D.deleteShare(); return ok({ ok: true }); },
});
// What anyone holding the link may see: the owner's station and radio figures, nothing else (share.js). No sign-in.
async function routeShared(findShare, code) {
  const found = Share.CODE.test(code) && await findShare(code);
  if (!found) throw err(404, 'This link is not active. Ask the person who sent it for a new one.');
  const view = Share.publicView(found.state.data, found.share);
  if (!view) throw err(404, 'This person has not saved a station yet.');
  return ok(view);
}

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
// Phone sign-in by QR code. A signed-in browser hands over the sealed sign-in (made by /auth/handoff/seal; opaque here) and gets a short random code for the QR.
async function postHandoff({ req, D }) {
  if (!D.putHandoff) throw err(501, 'not available on this server');
  const b = await req.json();
  if (typeof b.sealed !== 'string' || !SEALED.test(b.sealed)) throw err(400, 'sealed sign-in required');
  const code = crypto.randomBytes(16).toString('base64url');
  await D.putHandoff({ codeHash: sha256(code), sealed: b.sealed, expiresAt: Date.now() + HANDOFF_SECONDS * 1000 });
  return ok({ code, expiresIn: HANDOFF_SECONDS });
}
// The phone, not yet signed in, trades the code from the QR for the sealed sign-in. Works once.
async function takeHandoffRoute(takeHandoff, req) {
  const b = await req.json();
  if (typeof b.code !== 'string' || !CODE.test(b.code)) throw err(400, 'code required');
  const sealed = await takeHandoff(sha256(b.code));
  if (!sealed) throw err(404, 'This QR code has run out or was already used. Show a new one.');
  return ok({ sealed });
}

// Anonymous usage count: only a name from the fixed list is read from the body; the visitor's address and browser go to the counter, which keeps a daily hash.
async function postEvent(events, req) {
  const name = Analytics.eventName(await req.json());
  if (!name) throw err(400, 'unknown event');
  if (events) await events.record({ name, addr: Analytics.viewerAddress(req.headers['cloudfront-viewer-address']), ua: req.headers['user-agent'] });
  return ok({ ok: true }, 202);
}

// The first route in a table of [method, pattern, handler(match)] that fits the request, as a function to call, or null.
function matchRoute(table, req) {
  for (const [method, pattern, handler] of table) {
    const m = req.method === method && pattern.exec(req.path);
    if (m) return () => handler(m);
  }
  return null;
}

function createApi({ authorise, qrz, iono, publicIonosphere = false, ping = {}, deleteAccount = null, takeHandoff = null, events = null, findShare = null }) {
  async function routeIonosphere() {
    // global public maps only: nothing about the user is sent to NOAA.
    try { return ok(await iono()); } catch (e) { throw err(502, 'ionosphere data unavailable: ' + (e.message || e)); }
  }
  async function routeQrz({ req, D }) {
    const call = (req.query.get('call') || '').trim().toUpperCase(), creds = await D.getQrzCreds();
    if (!call) return ok({ configured: !!creds });
    if (!CALLSIGN.test(call) || call.length > 15) throw err(400, 'not a valid callsign');
    if (!creds) throw err(503, 'QRZ is not configured');
    return ok(await qrz.lookup(call, creds));
  }
  // The user's own QRZ login: checked with QRZ before it is kept, never sent back.
  async function putQrzCreds({ req, D }) {
    if (!D.putQrzCreds) throw err(501, 'not available on this server');
    const b = await req.json(), u = String(b.username || '').trim(), p = String(b.password || '');
    if (!u || !p || u.length > 64 || p.length > 128) throw err(400, 'username and password required');
    await qrz.verify({ u, p });
    await D.putQrzCreds(u, p);
    return ok({ ok: true, configured: true });
  }
  async function deleteQrzCreds({ D }) {
    if (!D.deleteQrzCreds) throw err(501, 'not available on this server');
    await D.deleteQrzCreds();
    return ok({ ok: true, configured: false });
  }
  async function routeAccount({ D }) {
    if (!deleteAccount) throw err(404, 'not found');
    await deleteAccount(D);
    return ok({ ok: true });
  }
  // [method or null for any, path pattern, handler]; the first match wins. A path with a method nobody handles is "not found".
  const ROUTES = [
    ['GET', /^\/api\/ionosphere$/, routeIonosphere], ['GET', /^\/api\/qrz$/, routeQrz], ['DELETE', /^\/api\/sandbox$/, routeSandboxReset],
    ['PUT', /^\/api\/qrz\/credentials$/, putQrzCreds], ['DELETE', /^\/api\/qrz\/credentials$/, deleteQrzCreds], ['DELETE', /^\/api\/account$/, routeAccount], ['POST', /^\/api\/handoff$/, postHandoff],
    [null, /^\/api\/state$/, routeState], [null, /^\/api\/share$/, routeShare], [null, /^\/api\/scans$/, routeScans],
    [null, /^\/api\/photos\/([a-z0-9]{1,40})$/, routePhoto], [null, /^\/api\/scans\/([a-z0-9]{1,40})$/, routeScan]
  ];
  // Public routes with an id in the path, written like ROUTES: [method, pattern, handler(match)].
  const PUBLIC = [['GET', /^\/api\/shared\/([^/]+)$/, m => routeShared(findShare, m[1])]];
  // The few routes that need no sign-in: ping, the public ionosphere maps (the hosted version) and a phone taking the sealed sign-in from a QR code.
  function publicRoute(req) {
    const is = (method, path) => req.method === method && req.path === path;
    if (is('GET', '/api/ping')) return () => ok(Object.assign({ ok: true, service: 'eme-planner' }, ping));
    if (publicIonosphere && is('GET', '/api/ionosphere')) return routeIonosphere;
    const shared = findShare && matchRoute(PUBLIC, req);
    if (shared) return shared;
    if (is('POST', '/api/event')) return () => postEvent(events, req);
    return takeHandoff && is('POST', '/api/handoff/take') ? () => takeHandoffRoute(takeHandoff, req) : null;
  }
  return async function handle(req) {
    const open = publicRoute(req);
    if (open) return open();
    const D = await authorise(req);
    for (const [method, pattern, handler] of ROUTES) {
      const m = pattern.exec(req.path);
      if (m && (method === null || method === req.method)) return handler({ req, D, m });
    }
    throw err(404, 'not found');
  };
}
module.exports = { createApi, scanRecord, scanSummaries, isJpeg };
