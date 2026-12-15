// One-off: copies a snapshot made by `node server/restore.js snapshot` (settings, sites, scans) into your account on the hosted app.
// It reads a snapshot folder only (never the live data/ folder) and sends it through the hosted API, signed in as you.
//   1. Sign in on the hosted site in your browser. Open the browser's developer tools > Application > Cookies and copy the VALUE of __Host-eme_at.
//   2. $env:EME_COOKIE = "<that value>"   (it lasts 15 minutes; run this soon after)
//   3. node tools/import-snapshot.js <snapshot folder> https://<your site>.cloudfront.net
// The account's settings must still be empty (a first save): it never overwrites saved settings. Scans are added as new scans. Panorama photos are not in snapshots.
'use strict';
const fs = require('fs'), path = require('path');

function readSnapshot(dir) {
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const sdir = path.join(dir, 'scans'), files = fs.existsSync(sdir) ? fs.readdirSync(sdir).filter(f => f.endsWith('.json')).sort() : [];
  return { state, scans: files.map(f => JSON.parse(fs.readFileSync(path.join(sdir, f), 'utf8'))) };
}

// Sends the snapshot with fetchFn. Returns { state: 'saved'|'skipped', scans: n } and throws on any refusal, so nothing fails quietly.
async function importSnapshot({ snapshot, origin, cookie, fetchFn = fetch }) {
  const call = async (method, p, body) => {
    const r = await fetchFn(origin + p, { method, headers: { 'Content-Type': 'application/json', Cookie: '__Host-eme_at=' + cookie, Origin: origin, 'X-EME-Request': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  const cur = await call('GET', '/api/state');
  if (cur.status !== 200) throw new Error('Could not read the account (HTTP ' + cur.status + '): is the cookie current?');
  let state = 'skipped';
  if (cur.json.rev === 0) {
    const put = await call('PUT', '/api/state', { ifRev: 0, data: snapshot.state.data });
    if (put.status !== 200) throw new Error('Saving the settings failed (HTTP ' + put.status + '): ' + JSON.stringify(put.json));
    state = 'saved';
  }
  let scans = 0;
  for (const s of snapshot.scans) {
    const r = await call('POST', '/api/scans', { label: s.label, source: s.source, bin: s.bin, el: s.el, ty: s.ty, dp: s.dp, tq: s.tq, photo: null, lat: s.lat, lon: s.lon, meta: s.meta });
    if (r.status !== 201) throw new Error('Adding scan "' + s.label + '" failed (HTTP ' + r.status + '): ' + JSON.stringify(r.json));
    scans++;
  }
  return { state, scans };
}

if (require.main === module) {
  const [dir, origin] = process.argv.slice(2), cookie = process.env.EME_COOKIE;
  if (!dir || !/^https:\/\/[^/]+$/.test(origin || '') || !cookie) { console.error('usage: $env:EME_COOKIE="<__Host-eme_at value>"; node tools/import-snapshot.js <snapshot folder> https://<your site>'); process.exit(1); }
  if (path.resolve(dir).split(path.sep).slice(-1)[0] === 'data') { console.error('Give a snapshot folder (data/snapshots/<name>), not the live data folder.'); process.exit(1); }
  importSnapshot({ snapshot: readSnapshot(path.resolve(dir)), origin, cookie }).then(r => console.log('Settings ' + r.state + '; ' + r.scans + ' scans added.'), e => { console.error(e.message); process.exit(1); });
}
module.exports = { readSnapshot, importSnapshot };
