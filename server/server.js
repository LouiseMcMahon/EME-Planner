/* EME Planner backend. Zero dependencies (Node 18+).
 *
 *   node server/server.js
 *
 * Serves the app and stores your data as JSON files under ./data :
 *   data/state.json        settings, sites, obstruction profile, DX stations (versioned with a revision number)
 *   data/scans/<id>.json   saved obstruction profiles / scans
 *   data/backups/          previous versions of state.json (last 30 kept)
 *   data/snapshots/        automatic copies of everything (every 6 h and at start-up; last 30 kept)
 *   data/trash/            deleted scans and photos (last 100 kept) - nothing is ever hard-deleted straight away
 *   data/photos/<id>.jpg   panorama images from live scans (kept until you delete them; not copied into snapshots)
 *   data/sandbox/          a completely separate dataset for testing; requests with header X-EME-Sandbox: 1 use it
 *   data/token.txt         access token (created on first run)
 *   data/qrz.json          optional {"username","password"} for QRZ callsign lookups (or env EME_QRZ_USER / EME_QRZ_PASS)
 *
 * Restore from a snapshot: node server/restore.js list | node server/restore.js <name>
 *
 * Environment: PORT (8787), HOST (0.0.0.0), EME_DATA, EME_TOKEN, EME_TRUST_PROXY, EME_TLS_CERT + EME_TLS_KEY
 */
'use strict';
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.EME_DATA || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY = 1024 * 1024, MAX_SCANS = 500, KEEP_BACKUPS = 30, KEEP_SNAPSHOTS = 30, KEEP_TRASH = 100;
const SNAP_DIR = path.join(DATA, 'snapshots');
fs.mkdirSync(DATA, { recursive: true });

/* ---------- datasets: the real one, and a sandbox that can never touch it ---------- */
const datasets = new Map();
function dataset(sandbox) {
  const dir = sandbox ? path.join(DATA, 'sandbox') : DATA;
  if (!datasets.has(dir)) {
    const d = { dir, sandbox: !!sandbox, STATE: path.join(dir, 'state.json'), SCANS: path.join(dir, 'scans'), BACKUPS: path.join(dir, 'backups'), TRASH: path.join(dir, 'trash'), PHOTOS: path.join(dir, 'photos') };
    for (const p of [d.SCANS, d.BACKUPS, d.TRASH, d.PHOTOS]) fs.mkdirSync(p, { recursive: true });
    datasets.set(dir, d);
  }
  return datasets.get(dir);
}
dataset(false);

/* ---------- token ---------- */
function loadToken() {
  if (process.env.EME_TOKEN) return process.env.EME_TOKEN;
  const f = path.join(DATA, 'token.txt');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const t = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(f, t + '\n', { mode: 0o600 });
  return t;
}
const TOKEN = loadToken();
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const tokenOk = given => crypto.timingSafeEqual(sha(given), sha(TOKEN));

/* ---------- brute-force limiter ---------- */
const fails = new Map();
function limited(ip) { const f = fails.get(ip); return !!f && f.count >= 10 && Date.now() < f.until; }
function noteFail(ip) {
  const f = fails.get(ip) || { count: 0, until: 0 };
  f.count++; f.until = Date.now() + 10 * 60 * 1000; fails.set(ip, f);
}

/* ---------- storage helpers ---------- */
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
function writeJSON(file, obj) {            // atomic: write temp then rename
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}
function pruneDir(dir, keep) {
  const files = fs.readdirSync(dir).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}
const getState = D => readJSON(D.STATE, { rev: 0, updatedAt: null, data: null });

/* ---------- snapshots of the real dataset ---------- */
function snapshot(reason) {
  const D = dataset(false);
  const scans = fs.readdirSync(D.SCANS).filter(f => f.endsWith('.json'));
  if (!fs.existsSync(D.STATE) && !scans.length) return null;
  const name = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + (reason ? '-' + reason : '');
  const dir = path.join(SNAP_DIR, name);
  fs.mkdirSync(path.join(dir, 'scans'), { recursive: true });
  if (fs.existsSync(D.STATE)) fs.copyFileSync(D.STATE, path.join(dir, 'state.json'));
  for (const f of scans) fs.copyFileSync(path.join(D.SCANS, f), path.join(dir, 'scans', f));
  pruneDir(SNAP_DIR, KEEP_SNAPSHOTS);
  return name;
}
function maybeSnapshot() {
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  const latest = fs.readdirSync(SNAP_DIR).sort().pop();
  const age = latest ? Date.now() - fs.statSync(path.join(SNAP_DIR, latest)).mtimeMs : Infinity;
  if (age > 6 * 3600 * 1000) { const n = snapshot('auto'); if (n) console.log('Snapshot saved: ' + n); }
}

/* ---------- validation ---------- */
const { validHorizon, validState, isObj, finite } = require('./validate.js');
const MAX_PHOTO = 4 * 1024 * 1024, MAX_PHOTOS = 300;

/* ---------- QRZ callsign lookup (server side, so your QRZ password never reaches a browser) ----------
 * Credentials: env EME_QRZ_USER / EME_QRZ_PASS, or data/qrz.json {"username":"...","password":"..."}.
 * QRZ's XML service needs a QRZ XML subscription to return grid / lat-lon. Results are cached for 24 h. */
const QRZ_URL = process.env.EME_QRZ_URL || 'https://xmldata.qrz.com/xml/current/';
const qrz = { key: null, cache: new Map() };
function qrzCreds() {
  if (process.env.EME_QRZ_USER && process.env.EME_QRZ_PASS) return { u: process.env.EME_QRZ_USER, p: process.env.EME_QRZ_PASS };
  const j = readJSON(path.join(DATA, 'qrz.json'), null);
  return j && j.username && j.password ? { u: String(j.username), p: String(j.password) } : null;
}
const xmlTag = (x, t) => { const m = new RegExp('<' + t + '>([^<]*)</' + t + '>', 'i').exec(x); return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : null; };
async function qrzGet(query) {
  const r = await fetch(QRZ_URL + '?' + query, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'eme-planner/1.0' } });
  if (!r.ok) throw err(502, 'QRZ returned HTTP ' + r.status);
  return r.text();
}
async function qrzLogin() {
  const c = qrzCreds(); if (!c) throw err(503, 'QRZ is not configured');
  const x = await qrzGet('username=' + encodeURIComponent(c.u) + '&password=' + encodeURIComponent(c.p) + '&agent=eme-planner-1.0');
  const key = xmlTag(x, 'Key');
  if (!key) throw err(502, 'QRZ login failed' + (xmlTag(x, 'Error') ? ': ' + xmlTag(x, 'Error').slice(0, 80) : ''));
  qrz.key = key; return key;
}
// The reply we keep from a QRZ callsign page; throws 404 when it has no location at all.
function qrzRecord(x, call) {
  const lat = parseFloat(xmlTag(x, 'lat')), lon = parseFloat(xmlTag(x, 'lon')), grid = xmlTag(x, 'grid');
  if (!Number.isFinite(lat) && !grid) throw err(404, 'QRZ has no location for this callsign (the XML subscription is needed for grid and lat/lon)');
  const name = [xmlTag(x, 'fname'), xmlTag(x, 'name')].filter(Boolean).join(' ');
  return { call: (xmlTag(x, 'call') || call).toUpperCase(), name, grid: grid || null, lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null,
    geoloc: xmlTag(x, 'geoloc'), country: xmlTag(x, 'country') };
}
const qrzExpired = e => /session|invalid/i.test(e) && !/not found/i.test(e);
function qrzRemember(call, v) { qrz.cache.set(call, { t: Date.now(), v }); if (qrz.cache.size > 500) qrz.cache.delete(qrz.cache.keys().next().value); }
async function qrzLookup(call) {
  const hit = qrz.cache.get(call); if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.v;
  for (let attempt = 0; attempt < 2; attempt++) {
    const key = qrz.key || await qrzLogin();
    const x = await qrzGet('s=' + encodeURIComponent(key) + '&callsign=' + encodeURIComponent(call));
    const e = xmlTag(x, 'Error');
    if (e && qrzExpired(e)) { qrz.key = null; continue; }     // expired key: log in again once
    if (e) throw err(/not found/i.test(e) ? 404 : 502, /not found/i.test(e) ? 'Callsign not found on QRZ' : 'QRZ error: ' + e.slice(0, 80));
    const v = qrzRecord(x, call);
    qrzRemember(call, v);
    return v;
  }
  throw err(502, 'QRZ session problem, try again');
}

/* ---------- http plumbing ---------- */
const SEC = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'",
};
function send(res, status, body, headers) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  const payload = isJson ? JSON.stringify(body) : body;
  res.writeHead(status, Object.assign({ 'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain', 'Cache-Control': 'no-store' }, SEC, headers));
  res.end(payload);
}
const err = (status, message) => Object.assign(new Error(message), { status });
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(err(413, 'body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(err(400, 'invalid JSON')); } });
    req.on('error', reject);
  });
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0, over = false;
    req.on('data', c => {
      n += c.length;
      if (n > limit) {
        // Do not keep the bytes. Let a little more through so the client can receive the 413, then cut the connection.
        if (!over) { over = true; reject(err(413, 'file too large')); }
        if (n > limit * 4) req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on('error', e => { if (!over) reject(e); });
  });
}

/* ---------- API ---------- */
// Who is calling: the client address (the forwarded one only behind a trusted tunnel/proxy; there every request arrives from 127.0.0.1).
function clientIp(req) {
  const fwd = process.env.EME_TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return fwd || req.socket.remoteAddress || '?';
}
// Throws unless the request carries the right bearer token; repeated failures lock the address out for a while.
function authorise(req) {
  const ip = clientIp(req);
  if (limited(ip)) throw err(429, 'too many failed attempts, try later');
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m || !tokenOk(m[1])) { noteFail(ip); throw err(401, 'unauthorised'); }
  fails.delete(ip);
}
// Runs the handler for the request's method; any other method is refused.
const byMethod = (ctx, handlers) => {
  if (!Object.hasOwn(handlers, ctx.req.method)) throw err(405, 'method not allowed');
  return handlers[ctx.req.method](ctx);
};
async function routeIonosphere({ res }) {
  // global public maps only: nothing about you is sent to NOAA. Cached for 6 h in DATA (shared by the sandbox: it is not your data).
  try { return send(res, 200, await require('./iono.js').get(DATA)); } catch (e) { throw err(502, 'ionosphere data unavailable: ' + (e.message || e)); }
}
async function routeQrz({ res, url }) {
  const call = (url.searchParams.get('call') || '').trim().toUpperCase();
  if (!call) return send(res, 200, { configured: !!qrzCreds() });
  if (!/^[A-Z0-9]{1,4}\/?[A-Z0-9]{1,8}(\/[A-Z0-9]{1,4})?$/.test(call) || call.length > 15) throw err(400, 'not a valid callsign');
  return send(res, 200, await qrzLookup(call));
}
function routeSandboxReset({ res, D }) {
  if (!D.sandbox) throw err(400, 'only valid with the sandbox header');
  for (const d of [D.SCANS, D.BACKUPS, D.TRASH, D.PHOTOS]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  fs.rmSync(D.STATE, { force: true });
  return send(res, 200, { ok: true });
}
async function putState({ req, res, D }) {
  const body = await readBody(req), cur = getState(D);
  if (!Number.isInteger(body.ifRev)) throw err(400, 'ifRev (integer) required');
  const bad = validState(body.data); if (bad) throw err(400, bad);
  if (body.ifRev !== cur.rev) return send(res, 409, { error: 'revision conflict', current: cur });
  if (cur.data) { fs.writeFileSync(path.join(D.BACKUPS, 'state-' + String(cur.rev).padStart(6, '0') + '-' + Date.now() + '.json'), JSON.stringify(cur)); pruneDir(D.BACKUPS, KEEP_BACKUPS); }
  const next = { rev: cur.rev + 1, updatedAt: new Date().toISOString(), data: body.data };
  writeJSON(D.STATE, next);
  return send(res, 200, { rev: next.rev, updatedAt: next.updatedAt });
}
const routeState = ctx => byMethod(ctx, { GET: ({ res, D }) => send(res, 200, getState(D)), PUT: putState });
function listScans({ res, D }) {
  const list = fs.readdirSync(D.SCANS).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(D.SCANS, f), null)).filter(Boolean)
    .map(s => ({ id: s.id, createdAt: s.createdAt, label: s.label, source: s.source, bin: s.bin, maxEl: Math.max(0, ...s.el), lat: s.lat, lon: s.lon }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return send(res, 200, list);
}
const arrOrNull = v => (Array.isArray(v) ? v : null);
const objOrNull = v => (isObj(v) ? v : null);
const numOrNull = v => (finite(v) ? v : null);
// The stored form of an uploaded scan: only known fields, with anything of the wrong type replaced by null.
function scanRecord(id, b) {
  return { id, createdAt: new Date().toISOString(), label: String(b.label || 'Untitled').slice(0, 80),
    source: ['scan', 'photo', 'manual'].includes(b.source) ? b.source : 'manual', bin: b.bin, el: b.el,
    ty: arrOrNull(b.ty), dp: arrOrNull(b.dp), tq: arrOrNull(b.tq), photo: objOrNull(b.photo), lat: numOrNull(b.lat), lon: numOrNull(b.lon), meta: objOrNull(b.meta) };
}
async function postScan({ req, res, D }) {
  const b = await readBody(req);
  if (!validHorizon({ bin: b.bin, el: b.el, ty: b.ty, dp: b.dp, tq: b.tq, photo: b.photo })) throw err(400, 'bad horizon');
  if (fs.readdirSync(D.SCANS).length >= MAX_SCANS) throw err(409, 'too many saved scans, delete some');
  const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), scan = scanRecord(id, b);
  writeJSON(path.join(D.SCANS, id + '.json'), scan);
  return send(res, 201, { id, createdAt: scan.createdAt });
}
const routeScans = ctx => byMethod(ctx, { GET: listScans, POST: postScan });
// Panorama photos taken during a live scan: raw JPEG bytes, stored beside the scans. Only valid JPEGs are accepted.
async function putPhoto({ req, res, D, m }) {
  const file = path.join(D.PHOTOS, m[1] + '.jpg');
  if (!fs.existsSync(file) && fs.readdirSync(D.PHOTOS).length >= MAX_PHOTOS) throw err(409, 'too many stored photos');
  const buf = await readRaw(req, MAX_PHOTO);
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw err(400, 'not a JPEG');
  fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
  return send(res, 200, { ok: true, bytes: buf.length });
}
const getPhoto = ({ res, D, m }) => send(res, 200, fs.readFileSync(path.join(D.PHOTOS, m[1] + '.jpg')), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
function deletePhoto({ res, D, m }) {
  fs.renameSync(path.join(D.PHOTOS, m[1] + '.jpg'), path.join(D.TRASH, Date.now() + '-photo-' + m[1] + '.jpg')); pruneDir(D.TRASH, KEEP_TRASH);
  return send(res, 200, { ok: true });
}
function routePhoto(ctx) {
  if (ctx.req.method !== 'PUT' && !fs.existsSync(path.join(ctx.D.PHOTOS, ctx.m[1] + '.jpg'))) throw err(404, 'not found');
  return byMethod(ctx, { PUT: putPhoto, GET: getPhoto, DELETE: deletePhoto });
}
// soft delete: move to trash, never lose a scan by accident
function deleteScan({ res, D, m }) {
  fs.renameSync(path.join(D.SCANS, m[1] + '.json'), path.join(D.TRASH, Date.now() + '-' + m[1] + '.json')); pruneDir(D.TRASH, KEEP_TRASH);
  return send(res, 200, { ok: true });
}
function routeScan(ctx) {
  const file = path.join(ctx.D.SCANS, ctx.m[1] + '.json');
  if (!fs.existsSync(file)) throw err(404, 'not found');
  return byMethod(ctx, { GET: ({ res }) => send(res, 200, readJSON(file, null)), DELETE: deleteScan });
}
// [method or null for any, path pattern, handler]; the first match wins. A path with a method nobody handles is "not found".
const ROUTES = [
  ['GET', /^\/api\/ionosphere$/, routeIonosphere], ['GET', /^\/api\/qrz$/, routeQrz], ['DELETE', /^\/api\/sandbox$/, routeSandboxReset],
  [null, /^\/api\/state$/, routeState], [null, /^\/api\/scans$/, routeScans],
  [null, /^\/api\/photos\/([a-z0-9]{1,40})$/, routePhoto], [null, /^\/api\/scans\/([a-z0-9]{1,40})$/, routeScan]
];
async function api(req, res, url) {
  if (url.pathname === '/api/ping' && req.method === 'GET') return send(res, 200, { ok: true, service: 'eme-planner' });
  authorise(req);
  // Requests marked as sandbox work on a completely separate dataset: they cannot read or change the real one.
  const D = dataset(req.headers['x-eme-sandbox'] === '1');
  for (const [method, pattern, handler] of ROUTES) {
    const m = pattern.exec(url.pathname);
    if (m && (method === null || method === req.method)) return handler({ req, res, url, D, m });
  }
  throw err(404, 'not found');
}


/* ---------- static files (strict allowlist: never the server, data or tests) ---------- */
const ALLOWED = /^\/(index\.html|scan\.html|sites\.html|bands\.html|qsomap\.html|obstructions\.html|data\.html|style\.css|js\/[A-Za-z0-9_.-]+\.js|js\/vendor\/[A-Za-z0-9_.-]+\.(js|css))$/;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw err(405, 'method not allowed');
  let p; try { p = decodeURIComponent(url.pathname); } catch (e) { throw err(400, 'bad path'); }
  if (p === '/') p = '/index.html';
  if (!ALLOWED.test(p)) throw err(404, 'not found');
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) throw err(404, 'not found');
  const body = fs.readFileSync(file);
  res.writeHead(200, Object.assign({ 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, SEC));
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function handle(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    if (e.status) return send(res, e.status, { error: e.message });
    console.error(e); return send(res, 500, { error: 'server error' });
  }
}

if (require.main === module) {
  const tls = process.env.EME_TLS_CERT && process.env.EME_TLS_KEY;
  const server = tls
    ? https.createServer({ cert: fs.readFileSync(process.env.EME_TLS_CERT), key: fs.readFileSync(process.env.EME_TLS_KEY) }, handle)
    : http.createServer(handle);
  server.listen(PORT, HOST, () => {
    const scheme = tls ? 'https' : 'http';
    console.log('EME Planner listening on ' + scheme + '://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT);
    console.log('Data folder: ' + DATA);
    if (!process.env.EME_TOKEN) console.log('First-time sign-in link: ' + scheme + '://localhost:' + PORT + '/#token=' + TOKEN);
    if (!tls) console.log('Note: plain HTTP. Phones will not allow camera/motion sensors on it; see README for HTTPS options.');
    maybeSnapshot(); setInterval(maybeSnapshot, 3600 * 1000);
  });
}
module.exports = { snapshot };
