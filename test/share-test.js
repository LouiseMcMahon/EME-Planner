// Sharing a sked page: what the owner may publish (server/share.js), what a visitor is shown, and the routes that serve it. Throwaway data folder only.
// Run: node test/share-test.js
const fs = require('fs'), os = require('os'), path = require('path');
const Share = require('../server/share.js'), { createApi } = require('../server/routes.js'), { createFsStore } = require('../server/store-fs.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ': ' + extra : '')); };

// ---- the options ----
const ok = Share.readOptions({ label: '  M7NHD ', bands: [432, 144] });
check('options: the label is trimmed and the bands sorted', ok.label === 'M7NHD' && ok.bands.join() === '144,432' && !ok.error);
check('options: an empty label is allowed (the page then says "a station")', Share.readOptions({ label: '', bands: [144] }).label === '');
check('options: a label of exactly 40 characters is allowed, 41 is not', !Share.readOptions({ label: 'x'.repeat(40), bands: [144] }).error && !!Share.readOptions({ label: 'x'.repeat(41), bands: [144] }).error);
check('options: the label must be text', !!Share.readOptions({ label: 5, bands: [144] }).error && !!Share.readOptions({ bands: [144] }).error);
check('options: nothing, a number or a list is not options', [undefined, null, 5, [], 'x'].every(b => !!Share.readOptions(b).error));
check('options: the bands must be a list of 1 to 20 different whole MHz between 30 and 100000',
  [undefined, [], '144', [144.5], ['144'], [29], [100001], [144, 144], Array.from({ length: 21 }, (_, i) => 100 + i)].every(b => !!Share.readOptions({ label: 'a', bands: b }).error));
check('options: the edges are allowed', Share.readOptions({ label: 'a', bands: [30, 100000] }).bands.join() === '30,100000' && Share.readOptions({ label: 'a', bands: Array.from({ length: 20 }, (_, i) => 100 + i) }).bands.length === 20);

// ---- codes ----
const c = Share.newCode();
check('codes: 22 URL-safe characters, never the same twice', Share.CODE.test(c) && c.length === 22 && Share.newCode() !== c);
check('codes: compared as whole strings, text only', Share.sameCode(c, c) && !Share.sameCode(c, c.slice(1) + 'x') && !Share.sameCode(c, c.slice(1)) && !Share.sameCode(c, null) && !Share.sameCode(undefined, c));

// ---- what a visitor sees ----
const el = new Array(72).fill(0).map((_, i) => (i === 30 ? 22.5 : 0)), bigState = {
  lat: 51.51234, lon: -0.12345, horizon: { bin: 5, el, ty: new Array(72).fill(1), dp: new Array(72).fill(4), tq: new Array(72).fill(101), sb: new Array(72).fill(2), photo: { id: 'abc', elMin: 0, elMax: 30 } },
  margin: 2, minEl: 5, maxLoss: 6, season: 'bare', lossTable: { a: 5, b: 99, 'bad key!': 1 }, altM: 123, ground: 9, wx: { rain: 5 }, sites: [{ id: 's1', name: 'Secret', lat: 1, lon: 2 }],
  stations: [{ name: 'DX', lat: 1, lon: 2 }], tagModel: { w: [] }, freq: 432,
  ants: { 144: { gain: 14, pw: 500, txLoss: 1, rxLoss: 0.5, nf: 0.4, beam: 30, dish: 0, pol: 'h', secret: 'x' }, 432: { gain: 18, pw: 100, nf: 'bad' }, 1296: { gain: 30, pw: 50 } },
};
const share = { code: c, label: 'M7NHD', bands: [144, 432], createdAt: 'a', updatedAt: '2026-12-15T10:00:00.000Z' }, v = Share.publicView(bigState, share);
check('view: the label, bands and date come from the share', v.label === 'M7NHD' && v.bands.join() === '144,432' && v.updatedAt === share.updatedAt);
check('view: the location is the centre of the 6-character square, not the saved point', v.loc === 'IO91wm' && Math.abs(v.lat - 51.5208) < 0.001 && Math.abs(v.lon - -0.1250) < 0.001 && v.lat !== bigState.lat && v.lon !== bigState.lon, v.loc + ' ' + v.lat + ' ' + v.lon);
check('view: only the chosen bands have antennas, with the numbers only', Object.keys(v.ants).join() === '144,432' && v.ants[144].gain === 14 && v.ants[144].pol === 'h' && !('secret' in v.ants[144]) && !('nf' in v.ants[432]) && v.ants[432].gain === 18);
check('view: the obstruction profile keeps elevations, types, depths and bases but not the photo or the confidence', v.horizon.bin === 5 && v.horizon.el[30] === 22.5 && v.horizon.ty.length === 72 && v.horizon.dp[0] === 4 && v.horizon.sb[0] === 2 && !('photo' in v.horizon) && !('tq' in v.horizon));
check('view: the planner rules come across, clamped', v.margin === 2 && v.minEl === 5 && v.maxLoss === 6 && v.season === 'bare');
check('view: the loss table keeps only sane keys and values', JSON.stringify(v.lossTable) === JSON.stringify({ a: 5 }));
const keys = Object.keys(v).sort().join();
check('view: exactly these fields and nothing more (no sites, stations, altitude, weather, ground, photos)', keys === 'ants,bands,horizon,label,lat,loc,lossTable,margin,maxLoss,minEl,season,updatedAt,lon'.split(',').sort().join(), keys);
check('view: nothing from the owner other than the allowed fields appears anywhere in the text', !/Secret|DX|123|tagModel|abc/.test(JSON.stringify(v).replace(/"label":"M7NHD"/, '')));
const w = Share.publicView({ lat: 10, lon: 10, horizon: { bin: 5, el: new Array(72).fill(0), ty: [1], sb: [99] }, margin: 'x', minEl: -5, maxLoss: 999, season: 'bogus', lossTable: 'x', ants: [] }, share);
check('view: bad values fall back to the defaults or the limits', w.margin === 1 && w.minEl === 0 && w.maxLoss === 40 && w.season === 'auto' && JSON.stringify(w.lossTable) === '{}' && JSON.stringify(w.ants) === '{}', JSON.stringify([w.margin, w.minEl, w.maxLoss, w.season]));
check('view: a profile whose types do not fit is sent without them', !('ty' in w.horizon) && !('sb' in w.horizon) && !('dp' in w.horizon));
check('view: the limits themselves stay (margin 20, minEl 90, maxLoss 40, and 0)', (() => { const x = Share.publicView({ lat: 1, lon: 1, horizon: { bin: 5, el: [0] }, margin: 20, minEl: 90, maxLoss: 0 }, share); return x.margin === 20 && x.minEl === 90 && x.maxLoss === 0; })());
check('view: no station saved gives nothing', [null, {}, { lat: 1, lon: 1 }, { lat: 1, lon: 1, horizon: {} }, { lon: 1, horizon: { el: [] } }, { lat: 1, horizon: { el: [] } }, 'x'].every(d => Share.publicView(d, share) === null));
check('view: an elevation above 90 or not a number is dropped from the bases', !('sb' in Share.publicView({ lat: 1, lon: 1, horizon: { bin: 180, el: [0, 0], sb: [0, 91] } }, share).horizon));

// ---- the routes, on a throwaway store ----
const req = (method, p, body) => ({ method, path: p, query: new URLSearchParams(), headers: {}, json: async () => body });
const refuse = status => async () => { const e = new Error('unauthorised'); e.status = status; throw e; };

async function ownerRoutes(run, D) {
  let r = await run('GET', '/api/share');
  check('route: no share yet', r.status === 200 && r.body.share === null);
  r = await run('PUT', '/api/share', { label: 'x', bands: [] });
  check('route: bad options are refused with the reason', r.status === 400 && /bands/.test(r.body.error));
  r = await run('PUT', '/api/share', { label: 'M7NHD', bands: [144] });
  const code = r.body.share.code;
  check('route: creating a share returns its code', r.status === 200 && Share.CODE.test(code) && r.body.share.label === 'M7NHD');
  r = await run('GET', '/api/shared/' + code);
  check('route: a link to an owner with no station saved says so', r.status === 404 && /not saved a station/.test(r.body.error));
  await D.putState(0, bigState);
  r = await run('GET', '/api/shared/' + code);
  check('route: the link shows the public view and no more', r.status === 200 && r.body.loc === 'IO91wm' && JSON.stringify(r.body) === JSON.stringify(Share.publicView(bigState, await D.getShare())));
  return code;
}

async function linkRoutes(run, code) {
  let r = await run('GET', '/api/shared/' + code.slice(0, 21) + '!');
  check('route: a malformed or unknown code is "not active"', r.status === 404 && /not active/.test(r.body.error) && (await run('GET', '/api/shared/' + 'a'.repeat(22))).status === 404);
  check('route: the link needs GET and has no other methods', (await run('POST', '/api/shared/' + code)).status !== 200 && (await run('DELETE', '/api/shared/' + code)).status !== 200);
  check('route: a longer path is not the link', (await run('GET', '/api/shared/' + code + '/x')).status !== 200);
  r = await run('PUT', '/api/share', { label: 'Garden', bands: [144, 432] });
  check('route: saving again keeps the code', r.body.share.code === code && r.body.share.label === 'Garden' && (await run('GET', '/api/shared/' + code)).body.label === 'Garden');
  check('route: only GET, PUT and DELETE on /api/share', (await run('POST', '/api/share', {})).status === 405);
  r = await run('DELETE', '/api/share');
  check('route: stopping sharing', r.status === 200 && (await run('GET', '/api/share')).body.share === null && (await run('GET', '/api/shared/' + code)).status === 404);
}

// a server without sharing, and one with it but no sign-in
async function signInRoutes(code) {
  const status = p => p.then(r => r.status, e => e.status);
  const closed = createApi({ authorise: refuse(401), qrz: null, iono: null }), open = createApi({ authorise: refuse(401), qrz: null, iono: null, findShare: async () => null });
  check('route: a server without sharing needs a sign-in for the link path like any other', (await status(closed(req('GET', '/api/shared/' + code)))) === 401);
  check('route: the link needs no sign-in, but /api/share does', (await status(open(req('GET', '/api/shared/' + code)))) === 404 && (await status(open(req('GET', '/api/share')))) === 401);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-share-')), store = createFsStore(dir), D = store.dataset(false);
  const api = createApi({ authorise: async () => D, qrz: null, iono: null, findShare: store.findShare });
  const run = async (method, p, body) => { try { return await api(req(method, p, body)); } catch (e) { return { status: e.status, body: { error: e.message } }; } };
  const code = await ownerRoutes(run, D);
  await linkRoutes(run, code);
  await signInRoutes(code);
  fs.rmSync(dir, { recursive: true, force: true });
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All sharing tests passed');
})().catch(e => { console.error(e); process.exit(1); });
