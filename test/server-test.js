// Backend API + security tests. Run: node test/server-test.js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const PORT = 8791, BASE = 'http://127.0.0.1:' + PORT, TOKEN = 'test-token-123';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-test-'));
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const call = async (method, p, body, token = TOKEN) => {
  const r = await fetch(BASE + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) { /* not json */ }
  return { status: r.status, json: j };
};
const horizon = () => ({ bin: 5, el: new Array(72).fill(0).map((_, i) => (i === 30 ? 22.5 : 0)) });

// ---- mock QRZ XML service (the real one needs a paid login, so tests never touch it) ----
const http = require('http');
let qrzLogins = 0, qrzLookups = 0, expireNext = false;
const mockQrz = http.createServer((req, res) => {
  const q = new URL(req.url, 'http://x').searchParams, xml = b => { res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end('<?xml version="1.0"?><QRZDatabase>' + b + '</QRZDatabase>'); };
  if (q.get('username')) { qrzLogins++; return q.get('username') === 'u' && q.get('password') === 'p&q' ? xml('<Session><Key>KEY' + qrzLogins + '</Key></Session>') : xml('<Session><Error>Username/password incorrect</Error></Session>'); }
  qrzLookups++;
  if (expireNext) { expireNext = false; return xml('<Session><Error>Session Timeout</Error></Session>'); }
  if (q.get('s') !== 'KEY' + qrzLogins) return xml('<Session><Error>Invalid session key</Error></Session>');
  const c = q.get('callsign');
  if (c === 'G4ABC') return xml('<Callsign><call>G4ABC</call><fname>Pat</fname><name>Smith &amp; Co</name><lat>52.1234</lat><lon>-1.5</lon><grid>IO92ad</grid><geoloc>user</geoloc><country>England</country></Callsign><Session><Key>x</Key></Session>');
  if (c === 'GRIDONLY') return xml('<Callsign><call>GRIDONLY</call><grid>JO22hh</grid><geoloc>grid</geoloc></Callsign>');
  if (c === 'NOLOC') return xml('<Callsign><call>NOLOC</call><name>X</name></Callsign>');
  return xml('<Session><Error>Not found: ' + c + '</Error></Session>');
});
// ---- mock NOAA GloTEC (tests never touch the network): an index and three global maps, 3 hours apart ----
const IONOPORT = 8793, T0 = Date.parse('2026-12-12T12:05:00Z');
const mapAt = k => JSON.stringify({ type: 'FeatureCollection', features: Array.from({ length: 5184 }, (_, n) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-177.5 + 5 * (n % 72), -88.75 + 2.5 * Math.floor(n / 72)] }, properties: { tec: 10 + k, hmF2: 300, NmF2: 1e12, quality_flag: 0, anomaly: 0 } })) });
let ionoFetches = 0;
const mockIono = http.createServer((req, res) => {
  ionoFetches++;
  if (req.url === '/products/glotec/geojson_2d_urt.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify([0, 3, 6].map(h => ({ url: '/products/glotec/geojson_2d_urt/glotec_' + h + '.geojson', time_tag: new Date(T0 - h * 3600e3).toISOString() })))); }
  const m = req.url.match(/glotec_(\d+)\.geojson$/); if (m) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(mapAt(+m[1])); }
  res.writeHead(404); res.end('no');
});
const QRZPORT = 8792;
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: Object.assign({}, process.env, { PORT, HOST: '127.0.0.1', EME_DATA: dir, EME_TOKEN: TOKEN, EME_QRZ_URL: 'http://127.0.0.1:' + QRZPORT + '/xml/', EME_IONO_BASE: 'http://127.0.0.1:' + IONOPORT, EME_QRZ_USER: 'u', EME_QRZ_PASS: 'p&q' }) });
srv.stderr.on('data', d => process.stderr.write(d));
let r, id, sb, realBefore, raw, x;
// The callsign in the saved settings: letters and digits (with an optional /prefix or /suffix), or blank.
async function checkCallsigns(bad, sb) {
  for (const c of ['G4 ABC', 4, 'A'.repeat(16)]) await bad('callsign ' + JSON.stringify(c) + ' rejected', { callsign: c });
  for (const c of ['', 'G4ABC', 'SM5/G4ABC']) { const x = await sb('PUT', '/api/state', { ifRev: 1, data: { lat: 1, lon: 1, callsign: c } }); check('callsign ' + JSON.stringify(c) + ' accepted', x.status !== 400, String(x.status)); }
}
async function part1() {
  await new Promise(r => mockQrz.listen(QRZPORT, '127.0.0.1', r));
  await new Promise(r => mockIono.listen(IONOPORT, '127.0.0.1', r));
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/ping'); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  r = await call('GET', '/api/ping', undefined, null);
  check('ping needs no token', r.status === 200 && r.json.service === 'eme-planner');
  r = await call('GET', '/api/state', undefined, null);
  check('state without token -> 401', r.status === 401);
  r = await call('GET', '/api/state', undefined, 'wrong');
  check('state with wrong token -> 401', r.status === 401);
  r = await call('GET', '/api/state');
  check('empty state rev 0', r.status === 200 && r.json.rev === 0);
  r = await call('PUT', '/api/state', { ifRev: 0, data: { lat: 52, lon: -1, horizon: horizon(), stations: [{ name: 'DL0XX', lat: 52.5, lon: 13 }] } });
  check('first save -> rev 1', r.status === 200 && r.json.rev === 1);
  r = await call('PUT', '/api/state', { ifRev: 0, data: { lat: 1, lon: 1 } });
  check('stale rev -> 409 with current', r.status === 409 && r.json.current.rev === 1 && r.json.current.data.lat === 52);
  r = await call('PUT', '/api/state', { ifRev: 1, data: { lat: 52, lon: -1, horizon: horizon(), stations: [] } });
  check('second save -> rev 2', r.status === 200 && r.json.rev === 2);
  check('backup written of rev 1', fs.readdirSync(path.join(dir, 'backups')).length === 1);
  r = await call('GET', '/api/state');
}
async function part2() {
  check('state round trip', r.json.rev === 2 && r.json.data.horizon.el[30] === 22.5);
  r = await call('PUT', '/api/state', { ifRev: 2, data: { horizon: { bin: 5, el: [1, 2, 3] } } });
  check('bad horizon length rejected', r.status === 400);
  r = await call('PUT', '/api/state', { ifRev: 2, data: { horizon: { bin: 5, el: new Array(72).fill(95) } } });
  check('elevation > 90 rejected', r.status === 400);
  r = await call('PUT', '/api/state', { ifRev: 2, data: { lat: 'x' } });
  check('bad lat rejected', r.status === 400);
  r = await call('PUT', '/api/state', { ifRev: 2, data: { sites: [{ id: 'a1', name: 'x', lat: 52, lon: -2, horizon: { bin: 5, el: new Array(72).fill(1) } }, { id: '../x', name: 'bad', lat: 1, lon: 1, horizon: horizon() }] } });
  check('site with bad id rejected', r.status === 400);
  r = await call('PUT', '/api/state', { ifRev: 2, data: { lat: 52, lon: -1, horizon: horizon(), stations: [], activeSite: 'a1', sites: [{ id: 'a1', name: 'Garden', lat: 52, lon: -2, horizon: horizon() }] } });
  check('valid sites accepted (rev 3)', r.status === 200 && r.json.rev === 3);
  r = await call('GET', '/api/state');
  r = await call('PUT', '/api/state', { ifRev: 3, data: { lat: 52, lon: -1, horizon: horizon(), stations: [] } });
  check('state without sites still accepted (rev 4)', r.status === 200 && r.json.rev === 4);
  r = await call('GET', '/api/state');
  check('rev is 4 for later checks', r.json.rev === 4);
  r = await call('PUT', '/api/state', { data: {} });
  check('missing ifRev rejected', r.status === 400);
  r = await call('POST', '/api/scans', { label: 'Winter scan', source: 'scan', ...horizon(), lat: 52, lon: -1 });
  check('create scan', r.status === 201 && /^[a-z0-9]+$/.test(r.json.id));
  id = r.json.id;
  r = await call('GET', '/api/scans');
  check('list scans', r.status === 200 && r.json.length === 1 && r.json[0].maxEl === 22.5 && r.json[0].label === 'Winter scan');
  r = await call('GET', '/api/scans/' + id);
}
async function part3() {
  check('get scan', r.status === 200 && r.json.el[30] === 22.5);
  r = await call('POST', '/api/scans', { label: 'x', bin: 7, el: [] });
  check('bad scan rejected', r.status === 400);
  r = await call('GET', '/api/scans/..%2f..%2fdata%2ftoken');
  check('scan id traversal -> 404', r.status === 404);
  r = await call('DELETE', '/api/scans/' + id);
  check('delete scan', r.status === 200);
  r = await call('GET', '/api/scans');
  check('scan gone', r.json.length === 0);
  const big = await fetch(BASE + '/api/state', { method: 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ifRev: 2, data: { pad: 'x'.repeat(1.2 * 1024 * 1024) } }) }).then(x => x.status, () => 'reset');
  check('oversize body refused', big === 413 || big === 'reset', String(big));
  for (const [p, want] of [['/', 200], ['/index.html', 200], ['/scan.html', 200], ['/sites.html', 200], ['/qsomap.html', 200], ['/obstructions.html', 200], ['/js/astro.js', 200], ['/style.css', 200]]) {
    const s = await fetch(BASE + p).then(x => x.status); check('static ' + p, s === want, String(s));
  }
  for (const p of ['/server/server.js', '/data/state.json', '/data/token.txt', '/test/test.js', '/README.md', '/js/../server/server.js', '/%2e%2e/server/server.js', '/js/%2e%2e/%2e%2e/server/server.js', '/.claude/launch.json']) {
    const s = await fetch(BASE + p).then(x => x.status); check('blocked ' + p, s === 404, String(s));
  }
  const hdr = await fetch(BASE + '/');
  check('CSP + nosniff headers', !!hdr.headers.get('content-security-policy') && hdr.headers.get('x-content-type-options') === 'nosniff');
}
async function part4() {
  sb = async (method, p, body) => { const x = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN, 'X-EME-Sandbox': '1' }, body: body === undefined ? undefined : JSON.stringify(body) }); let j = null; try { j = await x.json(); } catch (e) {} return { status: x.status, json: j }; };
  realBefore = JSON.stringify((await call('GET', '/api/state')).json);
  const scansBefore = JSON.stringify((await call('GET', '/api/scans')).json);
  r = await sb('GET', '/api/state');
  check('sandbox starts empty (rev 0)', r.status === 200 && r.json.rev === 0 && r.json.data === null);
  r = await sb('PUT', '/api/state', { ifRev: 0, data: { lat: 1, lon: 2, horizon: horizon(), sites: [{ id: 'sbx1', name: 'Test', lat: 1, lon: 2, horizon: horizon() }] } });
  check('sandbox write ok', r.status === 200 && r.json.rev === 1);
  r = await sb('POST', '/api/scans', { label: 'sandbox scan', source: 'scan', bin: 5, el: new Array(72).fill(3) });
  check('sandbox scan create', r.status === 201);
  const sbScan = r.json && r.json.id;
  check('real state unchanged by sandbox writes', JSON.stringify((await call('GET', '/api/state')).json) === realBefore);
  check('real scans unchanged by sandbox writes', JSON.stringify((await call('GET', '/api/scans')).json) === scansBefore);
  r = await call('GET', '/api/scans/' + sbScan);
  check('real dataset cannot see sandbox scan', r.status === 404);
  r = await call('DELETE', '/api/sandbox');
  check('sandbox reset refused without sandbox header', r.status === 400);
  check('real state still unchanged after refused reset', JSON.stringify((await call('GET', '/api/state')).json) === realBefore);
  r = await sb('DELETE', '/api/sandbox');
  check('sandbox reset ok', r.status === 200);
  r = await sb('GET', '/api/state');
}
async function part5() {
  check('sandbox empty after reset', r.json.rev === 0);
  check('real state unchanged after sandbox reset', JSON.stringify((await call('GET', '/api/state')).json) === realBefore);
  const tyOk = new Array(72).fill(0).map((_, i) => i % 3);
  r = await sb('PUT', '/api/state', { ifRev: 0, data: { lat: 1, lon: 1, horizon: { bin: 5, el: new Array(72).fill(5), ty: tyOk }, maxLoss: 3, season: 'auto', lossTable: { decid_bare: 1.5, decid_leaf: 4, evergreen: 6 },
    tagModel: { w: [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0]], n: 3 } } });
  check('state with types, loss settings and tag model accepted', r.status === 200, JSON.stringify(r.json));
  const bad = async (name, data) => { const x = await sb('PUT', '/api/state', { ifRev: 1, data: Object.assign({ lat: 1, lon: 1 }, data) }); check(name, x.status === 400, String(x.status)); };
  await bad('type value 3 rejected', { horizon: { bin: 5, el: new Array(72).fill(5), ty: new Array(72).fill(3) } });
  await bad('type array of wrong length rejected', { horizon: { bin: 5, el: new Array(72).fill(5), ty: [0, 1] } });
  await bad('maxLoss out of range rejected', { maxLoss: 99 });
  await bad('antenna with absurd gain rejected', { ants: { 432: { gain: 500, pw: 100 } } });
  for (const [name, ants] of [['antenna with negative power', { 432: { gain: 20, pw: -5 } }], ['antenna keyed by a non-numeric band', { abc: { gain: 20, pw: 5 } }]]) await bad(name + ' rejected', { ants });
  await bad('link with unknown mode rejected', { link: { mode: 'x', partner: 'base' } });
  { const x = await sb('PUT', '/api/state', { ifRev: 1, data: { lat: 1, lon: 1, link: { mode: 'q65-60b', partner: 'base' } } }); check('link with a Q65 mode accepted', x.status !== 400, String(x.status)); }
  await checkCallsigns(bad, sb);
  await bad('unknown season rejected', { season: 'monsoon' });
  await bad('negative loss table value rejected', { lossTable: { evergreen: -4 } });
  await bad('tag model with wrong shape rejected', { tagModel: { w: [[1, 2]], n: 1 } });
  await bad('tag model with huge weight rejected', { tagModel: { w: [new Array(8).fill(999), new Array(8).fill(0), new Array(8).fill(0)] } });
  r = await sb('POST', '/api/scans', { label: 'typed', source: 'scan', bin: 5, el: new Array(72).fill(4), ty: tyOk });
  check('scan with types stored', r.status === 201);
  const got = await sb('GET', '/api/scans/' + r.json.id);
  check('scan types returned', got.json && JSON.stringify(got.json.ty) === JSON.stringify(tyOk));
  r = await sb('POST', '/api/scans', { label: 'badty', source: 'scan', bin: 5, el: new Array(72).fill(4), ty: new Array(72).fill(7) });
}
async function part6() {
  check('scan with bad types rejected', r.status === 400);
  await sb('DELETE', '/api/sandbox');
  r = await call('POST', '/api/scans', { label: 'to delete', source: 'manual', bin: 5, el: new Array(72).fill(2) });
  const delId = r.json.id;
  r = await call('DELETE', '/api/scans/' + delId);
  check('scan delete ok', r.status === 200);
  check('deleted scan kept in trash', fs.readdirSync(path.join(dir, 'trash')).some(f => f.endsWith('-' + delId + '.json')));
  r = await call('GET', '/api/scans/' + delId);
  check('deleted scan no longer served', r.status === 404);
  const rs = (...a) => require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'server', 'restore.js'), ...a], { env: Object.assign({}, process.env, { EME_DATA: dir }), encoding: 'utf8' });
  const snapOut = rs('snapshot');
  check('manual snapshot works', snapOut.status === 0 && /manual/.test(snapOut.stdout), snapOut.stdout + snapOut.stderr);
  const snapName = snapOut.stdout.trim().split(/\s+/).pop();
  const stBefore = (await call('GET', '/api/state')).json;
  await call('PUT', '/api/state', { ifRev: stBefore.rev, data: { lat: 10, lon: 10, horizon: horizon(), stations: [] } });
  const rest = rs(snapName);
  check('restore runs', rest.status === 0, rest.stdout + rest.stderr);
  const after = (await call('GET', '/api/state')).json;
  check('restore brings data back with a newer revision', after.rev > stBefore.rev + 1 - 1 && JSON.stringify(after.data) === JSON.stringify(stBefore.data), JSON.stringify([after.rev, stBefore.rev]));
  check('restore took a safety snapshot first', fs.readdirSync(path.join(dir, 'snapshots')).some(f => /pre-restore/.test(f)));
  check('restore rejects unknown snapshot', rs('nope-nope').status === 1);
  check('static sites.html + env.js served', (await fetch(BASE + '/sites.html')).status === 200 && (await fetch(BASE + '/data.html')).status === 200 && (await fetch(BASE + '/js/env.js')).status === 200);
  r = await call('GET', '/api/ionosphere', undefined, null);
  check('ionosphere needs the token', r.status === 401);
}
async function part7() {
  r = await call('GET', '/api/ionosphere');
  check('ionosphere maps returned and compacted', r.status === 200 && r.json.maps.length === 3 && r.json.maps[0].tec.length === 5184 && r.json.maps[2].tec[0] === 100 && r.json.maps[0].hm[0] === 300 && r.json.grid.nlon === 72, r.status + ' ' + JSON.stringify(r.json).slice(0, 80));
  check('maps are in time order, newest last', r.json.maps[0].t < r.json.maps[2].t && r.json.latest === r.json.maps[2].t);
  { const n = ionoFetches; await call('GET', '/api/ionosphere'); check('ionosphere result cached (no new downloads)', ionoFetches === n); }
  check('cache file written to the data folder (not the user state)', fs.existsSync(path.join(dir, 'ionosphere-cache.json')));
}
async function part7b() {
  r = await call('GET', '/api/qrz');
  check('qrz status says configured', r.status === 200 && r.json.configured === true);
  r = await call('GET', '/api/qrz?call=G4ABC', undefined, null);
  check('qrz needs the token', r.status === 401);
  r = await call('GET', '/api/qrz?call=g4abc');
  check('qrz lookup returns position (lowercase input ok)', r.status === 200 && r.json.lat === 52.1234 && r.json.lon === -1.5 && r.json.grid === 'IO92ad' && r.json.geoloc === 'user', JSON.stringify(r.json));
  check('qrz name decoded, no address leaked', r.json.name === 'Pat Smith & Co' && !('addr1' in r.json) && !('addr2' in r.json));
}
async function part7c() {
  const lk = qrzLookups;
  await call('GET', '/api/qrz?call=G4ABC');
  check('qrz result cached (no second QRZ call)', qrzLookups === lk);
  r = await call('GET', '/api/qrz?call=GRIDONLY');
  check('qrz grid-only result', r.status === 200 && r.json.grid === 'JO22hh' && r.json.lat === null);
  r = await call('GET', '/api/qrz?call=NOLOC');
  check('qrz without location -> 404 with explanation', r.status === 404 && /subscription/.test(r.json.error));
  r = await call('GET', '/api/qrz?call=ZZ9ZZZ');
  check('qrz not found -> 404', r.status === 404 && /not found/i.test(r.json.error));
  expireNext = true;
}
async function part8() {
  const lg = qrzLogins;
  r = await call('GET', '/api/qrz?call=GRIDONLY2'.replace('GRIDONLY2', 'ZZ8ZZZ'));
  check('qrz expired session triggers one re-login', qrzLogins === lg + 1 && r.status === 404, qrzLogins + ' logins, status ' + r.status);
  for (const bad of ['a b', '../x', 'X'.repeat(30), '<script>']) { r = await call('GET', '/api/qrz?call=' + encodeURIComponent(bad)); check('qrz rejects bad callsign ' + JSON.stringify(bad.slice(0, 12)), r.status === 400); }
  check('qrz password never in any response', !JSON.stringify(r.json).includes('p&q'));
  mockQrz.close();
  raw = (method, p, body, hdr) => fetch(BASE + p, { method, headers: Object.assign({ Authorization: 'Bearer ' + TOKEN }, hdr || {}), body });
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7)]);
  x = await raw('PUT', '/api/photos/pano1', jpg, { 'Content-Type': 'image/jpeg' });
  check('photo upload ok', x.status === 200);
  x = await raw('GET', '/api/photos/pano1');
  const back = Buffer.from(await x.arrayBuffer());
  check('photo round trip, served as image/jpeg', x.status === 200 && x.headers.get('content-type') === 'image/jpeg' && back.equals(jpg));
  x = await fetch(BASE + '/api/photos/pano1');
  check('photo needs the token', x.status === 401);
  x = await raw('PUT', '/api/photos/pano2', Buffer.from('<html>not an image</html>'));
  check('non-JPEG refused', x.status === 400);
  x = await raw('PUT', '/api/photos/pano3', Buffer.concat([jpg, Buffer.alloc(5 * 1024 * 1024)]));
  check('oversize photo refused', x.status === 413);
  x = await raw('PUT', '/api/photos/' + encodeURIComponent('../state'), jpg);
  check('path-like photo id refused', x.status === 404 || x.status === 400);
}
async function part9() {
  x = await raw('GET', '/api/photos/ABC');
  check('uppercase id refused', x.status === 404 || x.status === 400);
  x = await raw('GET', '/api/photos/missing');
  check('missing photo -> 404', x.status === 404);
  x = await raw('GET', '/api/photos/pano1', undefined, { 'X-EME-Sandbox': '1' });
  check('sandbox cannot see real photos', x.status === 404);
  r = await call('POST', '/api/scans', { label: 'with photo', source: 'scan', bin: 5, el: new Array(72).fill(3), ty: new Array(72).fill(1), tq: new Array(72).fill(80), photo: { id: 'pano1', elMin: -10, elMax: 70 } });
  check('scan accepts tq and photo', r.status === 201, JSON.stringify(r.json).slice(0, 80));
  r = await call('GET', '/api/scans/' + r.json.id);
  check('scan returns tq and photo', r.json.tq && r.json.tq[0] === 80 && r.json.photo && r.json.photo.id === 'pano1');
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), tq: new Array(72).fill(150) });
  check('tq out of range refused', r.status === 400);
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), tq: [1, 2] });
  check('tq wrong length refused', r.status === 400);
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), photo: { id: '../x', elMin: 0, elMax: 10 } });
  check('bad photo id in scan refused', r.status === 400);
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), photo: { id: 'ok1', elMin: 50, elMax: 10 } });
  check('inverted photo range refused', r.status === 400);
  r = await call('POST', '/api/scans', { label: 'dp', source: 'scan', bin: 5, el: new Array(72).fill(3), ty: new Array(72).fill(1), dp: new Array(72).fill(4) });
  check('scan accepts per-bin depth', r.status === 201);
  r = await call('GET', '/api/scans/' + r.json.id);
  check('scan returns depth', r.json.dp && r.json.dp[0] === 4);
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), dp: new Array(72).fill(99) });
  check('depth out of range refused', r.status === 400);
}
async function part10() {
  r = await call('POST', '/api/scans', { label: 'x', source: 'scan', bin: 5, el: new Array(72).fill(3), dp: [1] });
  check('depth wrong length refused', r.status === 400);
  x = await raw('DELETE', '/api/photos/pano1');
  check('photo delete ok', x.status === 200);
  x = await raw('GET', '/api/photos/pano1');
  check('deleted photo gone', x.status === 404);
  check('deleted photo went to trash', fs.readdirSync(path.join(dir, 'trash')).some(f => /photo-pano1/.test(f)));
  for (let i = 0; i < 12; i++) await call('GET', '/api/state', undefined, 'bad' + i);
  r = await call('GET', '/api/state');
  check('limiter blocks after repeated failures', r.status === 429, String(r.status));
  srv.kill();
  mockQrz.close();
  mockIono.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All server tests passed');
}
(async () => {
  await part1();
  await part2();
  await part3();
  await part4();
  await part5();
  await part6();
  await part7();
  await part7b();
  await part7c();
  await part8();
  await part9();
  await part10();
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
