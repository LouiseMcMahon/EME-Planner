// tools/import-snapshot.js with a fake hosted API: it sends the right headers, never overwrites saved settings, and stops on any refusal.
// Run: node test/import-snapshot-test.js
const fs = require('fs'), os = require('os'), path = require('path');
const { readSnapshot, importSnapshot } = require('../tools/import-snapshot.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-imp-'));
fs.mkdirSync(path.join(dir, 'scans'));
fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ rev: 7, data: { lat: 1 } }));
for (const [f, label] of [['b.json', 'Second'], ['a.json', 'First']]) fs.writeFileSync(path.join(dir, 'scans', f), JSON.stringify({ id: f, label, source: 'scan', bin: 30, el: [1, 2], ty: null, dp: null, tq: null, photo: { x: 1 }, lat: 5, lon: 6, meta: null }));
fs.writeFileSync(path.join(dir, 'scans', 'notes.txt'), 'ignore me');
const snap = readSnapshot(dir);
check('reads the settings and only the .json scans, in name order', all(snap.state.data.lat === 1, snap.scans.map(s => s.label).join() === 'First,Second'));

const fakeApi = ({ rev = 0, putStatus = 200, postStatus = 201, getStatus = 200 } = {}) => {
  const calls = [];
  return { calls, fetchFn: async (url, init) => { calls.push({ url, init }); const m = init.method;
    if (m === 'GET') return { status: getStatus, json: async () => ({ rev }) };
    if (m === 'PUT') return { status: putStatus, json: async () => ({ rev: 1 }) };
    return { status: postStatus, json: async () => ({ id: 'n' }) }; } };
};
(async () => {
  const a = fakeApi(), r = await importSnapshot({ snapshot: snap, origin: 'https://x.example', cookie: 'tok', fetchFn: a.fetchFn });
  check('empty account: settings saved first (ifRev 0), then each scan', all(r.state === 'saved', r.scans === 2, a.calls.map(c => c.init.method).join() === 'GET,PUT,POST,POST', JSON.parse(a.calls[1].init.body).ifRev === 0));
  const h = a.calls[1].init.headers;
  check('every request is signed in and carries the anti-forgery headers', a.calls.every(c => c.init.headers.Cookie === '__Host-eme_at=tok' && c.init.headers['X-EME-Request'] === '1' && c.init.headers.Origin === 'https://x.example') && h['Content-Type'] === 'application/json');
  check('scans are sent without the photo (photos are not in snapshots)', JSON.parse(a.calls[2].init.body).photo === null);
  const b = fakeApi({ rev: 3 }), r2 = await importSnapshot({ snapshot: snap, origin: 'https://x.example', cookie: 'tok', fetchFn: b.fetchFn });
  check('an account that already has settings keeps them', all(r2.state === 'skipped', !b.calls.some(c => c.init.method === 'PUT')));
  const bad = async o => importSnapshot({ snapshot: snap, origin: 'https://x.example', cookie: 'tok', fetchFn: fakeApi(o).fetchFn }).then(() => null, e => e.message);
  check('an expired cookie stops it before anything is sent', /HTTP 401/.test(await bad({ getStatus: 401 })));
  check('a refused settings save stops it', /Saving the settings failed \(HTTP 400\)/.test(await bad({ putStatus: 400 })));
  check('a refused scan stops it', /Adding scan "First" failed \(HTTP 409\)/.test(await bad({ postStatus: 409 })));
  fs.rmSync(dir, { recursive: true });
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All import tests passed');
})();
