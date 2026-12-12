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
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const PHOTO_ID = /^[a-z0-9]{1,40}$/, MAX_PHOTO = 4 * 1024 * 1024, MAX_PHOTOS = 300;
function validHorizon(h) {
  if (!isObj(h)) return false;
  const { bin, el } = h;
  const ty = h.ty;      // optional obstruction type per bin: 0 solid, 1 deciduous foliage, 2 evergreen foliage
  return Number.isInteger(bin) && bin >= 1 && bin <= 30 && 360 % bin === 0 && Array.isArray(el) && el.length === 360 / bin &&
    el.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 90) &&
    (ty === undefined || ty === null || (Array.isArray(ty) && ty.length === el.length && ty.every(v => v === 0 || v === 1 || v === 2))) &&
    // dp: foliage depth in metres per bin (0 = use the default depth setting)
    (h.dp === undefined || h.dp === null || (Array.isArray(h.dp) && h.dp.length === el.length && h.dp.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 60))) &&
    // tq: how sure each type is. -1 = not assessed, 0..100 = automatic guess confidence %, 101 = confirmed by the user
    (h.tq === undefined || h.tq === null || (Array.isArray(h.tq) && h.tq.length === el.length && h.tq.every(v => Number.isInteger(v) && v >= -1 && v <= 101))) &&
    // photo: reference to a stored panorama image and the elevation range its rows cover
    (h.photo === undefined || h.photo === null || (isObj(h.photo) && typeof h.photo.id === 'string' && PHOTO_ID.test(h.photo.id) && finite(h.photo.elMin) && finite(h.photo.elMax) && h.photo.elMin >= -90 && h.photo.elMax <= 90 && h.photo.elMin < h.photo.elMax));
}
const finite = v => typeof v === 'number' && Number.isFinite(v);
function validState(d) {
  if (!isObj(d)) return 'data must be an object';
  if (d.horizon !== undefined && !validHorizon(d.horizon)) return 'bad horizon';
  if (d.lat !== undefined && !(finite(d.lat) && Math.abs(d.lat) <= 90)) return 'bad lat';
  if (d.lon !== undefined && !(finite(d.lon) && Math.abs(d.lon) <= 180)) return 'bad lon';
  if (d.sites !== undefined && !(Array.isArray(d.sites) && d.sites.length <= 50 && d.sites.every(s => isObj(s) && typeof s.id === 'string' && /^[a-z0-9]{1,30}$/.test(s.id) &&
    typeof s.name === 'string' && s.name.length < 80 && finite(s.lat) && Math.abs(s.lat) <= 90 && finite(s.lon) && Math.abs(s.lon) <= 180 && validHorizon(s.horizon)))) return 'bad sites';
  if (d.activeSite != null && typeof d.activeSite !== 'string') return 'bad activeSite';
  if (d.beam !== undefined && !(finite(d.beam) && d.beam >= 0 && d.beam <= 90)) return 'bad beam';
  const num = (v, lo, hi) => v === undefined || v === null || (finite(v) && v >= lo && v <= hi);
  if (d.ants !== undefined && !(isObj(d.ants) && Object.keys(d.ants).length <= 20 && Object.entries(d.ants).every(([k, a]) => /^\d{2,6}$/.test(k) && isObj(a) &&
    num(a.gain, -10, 80) && num(a.pw, 0, 100000) && num(a.txLoss, 0, 30) && num(a.rxLoss, 0, 30) && num(a.nf, 0, 20) && num(a.beam, 0, 90) && num(a.dish, 0, 100)))) return 'bad ants';
  if (d.link !== undefined && !(isObj(d.link) && ['cw', 'jt65a', 'custom'].includes(d.link.mode) && ['base', 'custom'].includes(d.link.partner) && num(d.link.bw, 0.1, 10000) && num(d.link.snr, -60, 60) && num(d.link.pGain, -10, 80) && num(d.link.pPw, 0, 100000))) return 'bad link';
  if (d.faraday !== undefined && typeof d.faraday !== 'boolean') return 'bad faraday';
  if (d.maxLoss !== undefined && !(finite(d.maxLoss) && d.maxLoss >= 0 && d.maxLoss <= 40)) return 'bad maxLoss';
  if (d.season !== undefined && !['auto', 'leaf', 'bare'].includes(d.season)) return 'bad season';
  if (d.lossTable !== undefined && !(isObj(d.lossTable) && Object.values(d.lossTable).every(v => finite(v) && v >= 0 && v <= 60))) return 'bad lossTable';
  if (d.tagModel !== undefined && d.tagModel !== null && !(isObj(d.tagModel) && Array.isArray(d.tagModel.w) && d.tagModel.w.length === 3 &&
    d.tagModel.w.every(r => Array.isArray(r) && r.length === 8 && r.every(v => finite(v) && Math.abs(v) <= 50)))) return 'bad tagModel';
  if (d.stations !== undefined && !(Array.isArray(d.stations) && d.stations.length <= 200 &&
    d.stations.every(s => isObj(s) && typeof s.name === 'string' && s.name.length < 80 && finite(s.lat) && finite(s.lon)))) return 'bad stations';
  return null;
}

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
async function qrzLookup(call) {
  const hit = qrz.cache.get(call); if (hit && Date.now() - hit.t < 24 * 3600 * 1000) return hit.v;
  for (let attempt = 0; attempt < 2; attempt++) {
    const key = qrz.key || await qrzLogin();
    const x = await qrzGet('s=' + encodeURIComponent(key) + '&callsign=' + encodeURIComponent(call));
    const e = xmlTag(x, 'Error');
    if (e && /session|invalid/i.test(e) && !/not found/i.test(e)) { qrz.key = null; continue; }     // expired key: log in again once
    if (e) throw err(/not found/i.test(e) ? 404 : 502, /not found/i.test(e) ? 'Callsign not found on QRZ' : 'QRZ error: ' + e.slice(0, 80));
    const lat = parseFloat(xmlTag(x, 'lat')), lon = parseFloat(xmlTag(x, 'lon')), grid = xmlTag(x, 'grid');
    if (!Number.isFinite(lat) && !grid) throw err(404, 'QRZ has no location for this callsign (the XML subscription is needed for grid and lat/lon)');
    const name = [xmlTag(x, 'fname'), xmlTag(x, 'name')].filter(Boolean).join(' ');
    const v = { call: (xmlTag(x, 'call') || call).toUpperCase(), name, grid: grid || null, lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, geoloc: xmlTag(x, 'geoloc'), country: xmlTag(x, 'country') };
    qrz.cache.set(call, { t: Date.now(), v }); if (qrz.cache.size > 500) qrz.cache.delete(qrz.cache.keys().next().value);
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
async function api(req, res, url) {
  // Behind a tunnel/proxy every request arrives from 127.0.0.1; only then trust the forwarded client address.
  const fwd = process.env.EME_TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  const p = url.pathname, ip = fwd || req.socket.remoteAddress || '?';
  if (p === '/api/ping' && req.method === 'GET') return send(res, 200, { ok: true, service: 'eme-planner' });

  if (limited(ip)) return send(res, 429, { error: 'too many failed attempts, try later' });
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m || !tokenOk(m[1])) { noteFail(ip); return send(res, 401, { error: 'unauthorised' }); }
  fails.delete(ip);

  // Requests marked as sandbox work on a completely separate dataset: they cannot read or change the real one.
  const D = dataset(req.headers['x-eme-sandbox'] === '1');

  if (p === '/api/ionosphere' && req.method === 'GET') {
    // global public maps only: nothing about you is sent to NOAA. Cached for 6 h in DATA (shared by the sandbox: it is not your data).
    try { return send(res, 200, await require('./iono.js').get(DATA)); } catch (e) { throw err(502, 'ionosphere data unavailable: ' + (e.message || e)); }
  }
  if (p === '/api/qrz' && req.method === 'GET') {
    const call = (url.searchParams.get('call') || '').trim().toUpperCase();
    if (!call) return send(res, 200, { configured: !!qrzCreds() });
    if (!/^[A-Z0-9]{1,4}\/?[A-Z0-9]{1,8}(\/[A-Z0-9]{1,4})?$/.test(call) || call.length > 15) throw err(400, 'not a valid callsign');
    return send(res, 200, await qrzLookup(call));
  }

  if (p === '/api/sandbox' && req.method === 'DELETE') {
    if (!D.sandbox) throw err(400, 'only valid with the sandbox header');
    for (const d of [D.SCANS, D.BACKUPS, D.TRASH, D.PHOTOS]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
    fs.rmSync(D.STATE, { force: true });
    return send(res, 200, { ok: true });
  }

  if (p === '/api/state') {
    if (req.method === 'GET') return send(res, 200, getState(D));
    if (req.method === 'PUT') {
      const body = await readBody(req), cur = getState(D);
      if (!Number.isInteger(body.ifRev)) throw err(400, 'ifRev (integer) required');
      const bad = validState(body.data); if (bad) throw err(400, bad);
      if (body.ifRev !== cur.rev) return send(res, 409, { error: 'revision conflict', current: cur });
      if (cur.data) { fs.writeFileSync(path.join(D.BACKUPS, 'state-' + String(cur.rev).padStart(6, '0') + '-' + Date.now() + '.json'), JSON.stringify(cur)); pruneDir(D.BACKUPS, KEEP_BACKUPS); }
      const next = { rev: cur.rev + 1, updatedAt: new Date().toISOString(), data: body.data };
      writeJSON(D.STATE, next);
      return send(res, 200, { rev: next.rev, updatedAt: next.updatedAt });
    }
    throw err(405, 'method not allowed');
  }

  if (p === '/api/scans') {
    if (req.method === 'GET') {
      const list = fs.readdirSync(D.SCANS).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(D.SCANS, f), null)).filter(Boolean)
        .map(s => ({ id: s.id, createdAt: s.createdAt, label: s.label, source: s.source, bin: s.bin, maxEl: Math.max(0, ...s.el), lat: s.lat, lon: s.lon }))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return send(res, 200, list);
    }
    if (req.method === 'POST') {
      const b = await readBody(req);
      if (!validHorizon({ bin: b.bin, el: b.el, ty: b.ty, dp: b.dp, tq: b.tq, photo: b.photo })) throw err(400, 'bad horizon');
      if (fs.readdirSync(D.SCANS).length >= MAX_SCANS) throw err(409, 'too many saved scans, delete some');
      const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
      const scan = { id, createdAt: new Date().toISOString(), label: String(b.label || 'Untitled').slice(0, 80), source: ['scan', 'photo', 'manual'].includes(b.source) ? b.source : 'manual',
        bin: b.bin, el: b.el, ty: Array.isArray(b.ty) ? b.ty : null, dp: Array.isArray(b.dp) ? b.dp : null, tq: Array.isArray(b.tq) ? b.tq : null, photo: isObj(b.photo) ? b.photo : null, lat: finite(b.lat) ? b.lat : null, lon: finite(b.lon) ? b.lon : null, meta: isObj(b.meta) ? b.meta : null };
      writeJSON(path.join(D.SCANS, id + '.json'), scan);
      return send(res, 201, { id, createdAt: scan.createdAt });
    }
    throw err(405, 'method not allowed');
  }

  // Panorama photos taken during a live scan: raw JPEG bytes, stored beside the scans. Only valid JPEGs are accepted.
  const pm = /^\/api\/photos\/([a-z0-9]{1,40})$/.exec(p);
  if (pm) {
    const file = path.join(D.PHOTOS, pm[1] + '.jpg');
    if (req.method === 'PUT') {
      if (!fs.existsSync(file) && fs.readdirSync(D.PHOTOS).length >= MAX_PHOTOS) throw err(409, 'too many stored photos');
      const buf = await readRaw(req, MAX_PHOTO);
      if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw err(400, 'not a JPEG');
      fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
      return send(res, 200, { ok: true, bytes: buf.length });
    }
    if (!fs.existsSync(file)) throw err(404, 'not found');
    if (req.method === 'GET') return send(res, 200, fs.readFileSync(file), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' });
    if (req.method === 'DELETE') { fs.renameSync(file, path.join(D.TRASH, Date.now() + '-photo-' + pm[1] + '.jpg')); pruneDir(D.TRASH, KEEP_TRASH); return send(res, 200, { ok: true }); }
    throw err(405, 'method not allowed');
  }

  const sm = /^\/api\/scans\/([a-z0-9]{1,40})$/.exec(p);
  if (sm) {
    const file = path.join(D.SCANS, sm[1] + '.json');
    if (!fs.existsSync(file)) throw err(404, 'not found');
    if (req.method === 'GET') return send(res, 200, readJSON(file, null));
    if (req.method === 'DELETE') {            // soft delete: move to trash, never lose a scan by accident
      fs.renameSync(file, path.join(D.TRASH, Date.now() + '-' + sm[1] + '.json')); pruneDir(D.TRASH, KEEP_TRASH);
      return send(res, 200, { ok: true });
    }
    throw err(405, 'method not allowed');
  }
  throw err(404, 'not found');
}

/* ---------- static files (strict allowlist: never the server, data or tests) ---------- */
const ALLOWED = /^\/(index\.html|scan\.html|sites\.html|obstructions\.html|data\.html|style\.css|js\/[A-Za-z0-9_.-]+\.js)$/;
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
