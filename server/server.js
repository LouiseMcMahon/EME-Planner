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
 * Code: routes.js (the API), store-fs.js (these files), qrz.js, iono.js, validate.js. This file is only the local HTTP entry and token sign-in.
 *
 * Environment: PORT (8787), HOST (0.0.0.0), EME_DATA, EME_TOKEN, EME_TRUST_PROXY, EME_TLS_CERT + EME_TLS_KEY
 */
'use strict';
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { createFsStore, readJSON } = require('./store-fs.js');
const { createApi } = require('./routes.js');
const { createQrz } = require('./qrz.js');
const iono = require('./iono.js');
const { httpError: err } = require('./errors.js');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.EME_DATA || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY = 1024 * 1024;
const store = createFsStore(DATA);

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

/* ---------- QRZ: credentials from env EME_QRZ_USER / EME_QRZ_PASS, or data/qrz.json {"username":"...","password":"..."} ---------- */
function qrzCreds() {
  if (process.env.EME_QRZ_USER && process.env.EME_QRZ_PASS) return { u: process.env.EME_QRZ_USER, p: process.env.EME_QRZ_PASS };
  const j = readJSON(path.join(DATA, 'qrz.json'), null);
  return j && j.username && j.password ? { u: String(j.username), p: String(j.password) } : null;
}
const qrz = createQrz({ url: process.env.EME_QRZ_URL || 'https://xmldata.qrz.com/xml/current/', creds: qrzCreds });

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
// Requests marked as sandbox work on a completely separate dataset: they cannot read or change the real one.
function authorise(r) {
  const ip = clientIp(r.node);
  if (limited(ip)) throw err(429, 'too many failed attempts, try later');
  const m = /^Bearer (.+)$/.exec(r.headers.authorization || '');
  if (!m || !tokenOk(m[1])) { noteFail(ip); throw err(401, 'unauthorised'); }
  fails.delete(ip);
  return store.dataset(r.headers['x-eme-sandbox'] === '1');
}
// Ionosphere cache is kept in DATA, shared by the sandbox: it is not user data.
const api = createApi({ authorise, qrz, iono: () => iono.get(iono.fileCache(DATA)) });
// The node request as the plain object the routes expect.
const apiRequest = (req, url) => ({ node: req, method: req.method, path: url.pathname, query: url.searchParams, headers: req.headers,
  json: () => readBody(req), raw: limit => readRaw(req, limit) });

/* ---------- static files (strict allowlist: never the server, data or tests) ---------- */
const ALLOWED = /^\/(index\.html|scan\.html|sites\.html|bands\.html|qsomap\.html|obstructions\.html|data\.html|style\.css|js\/[A-Za-z0-9_.-]+\.js)$/;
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
    if (url.pathname.startsWith('/api/')) { const r = await api(apiRequest(req, url)); return send(res, r.status, r.body, r.headers); }
    return serveStatic(req, res, url);
  } catch (e) {
    if (e.status) return send(res, e.status, { error: e.message });
    console.error(e); return send(res, 500, { error: 'server error' });
  }
}

function maybeSnapshot() { const n = store.maybeSnapshot(); if (n) console.log('Snapshot saved: ' + n); }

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
module.exports = { snapshot: store.snapshot };
