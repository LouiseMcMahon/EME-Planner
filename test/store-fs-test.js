// The file store (server/store-fs.js) against the shared store contract, plus what only the file store does (trash, backups, snapshots).
// Uses a throwaway folder: never the real data (see CLAUDE.md).
const fs = require('fs'), os = require('os'), path = require('path');
const { createFsStore } = require('../server/store-fs.js');
const { runContract } = require('./store-contract.js');
let fail = 0;
const check = (name, ok) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-store-'));

// finding a share by its link: the real dataset first, then the sandbox, and a wrong code finds nothing
async function findingShares() {
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-store-share-')), st2 = createFsStore(fresh);
  check('no sandbox folder is made by looking for a link', (await st2.findShare('x'.repeat(22))) === null && !fs.existsSync(path.join(fresh, 'sandbox')));
  await st2.dataset(false).putState(0, { lat: 51 });
  const real = await st2.dataset(false).putShare({ label: 'real', bands: [144] }), sand = await st2.dataset(true).putShare({ label: 'sand', bands: [432] });
  const f1 = await st2.findShare(real.code), f2 = await st2.findShare(sand.code);
  check('a link finds its share and the owner state', f1.share.label === 'real' && f1.state.data.lat === 51);
  check('a sandbox link finds the sandbox share', f2.share.label === 'sand' && f2.state.data === null);
  check('an unknown or similar code finds nothing', (await st2.findShare('y'.repeat(22))) === null && (await st2.findShare(real.code.slice(0, 21))) === null);
  await st2.dataset(false).deleteShare();
  check('a stopped link finds nothing', (await st2.findShare(real.code)) === null);
  fs.rmSync(fresh, { recursive: true, force: true });
}

(async () => {
  const store = createFsStore(dir);
  await runContract(check, store.dataset(false), store.dataset(true));
  const D = store.dataset(false);
  check('same dataset object each time', store.dataset(false) === D && store.dataset(true) !== D);
  check('sandbox flag set only on the sandbox', store.dataset(true).sandbox === true && D.sandbox === false);
  check('sandbox lives in its own folder', fs.existsSync(path.join(dir, 'sandbox', 'scans')));
  check('reset cleared the backups', fs.readdirSync(path.join(dir, 'backups')).length === 0);
  await D.putState(0, { lat: 1 }); await D.putState(1, { lat: 2 });
  check('a backup is kept of the replaced state', fs.readdirSync(path.join(dir, 'backups')).length === 1);
  await D.addScan({ id: 'tr1', createdAt: '2026-01-01T00:00:00Z', el: [1] }); await D.deleteScan('tr1');
  check('deleted scan kept in trash', fs.readdirSync(path.join(dir, 'trash')).some(f => f.endsWith('-tr1.json')));
  const name = store.snapshot('test');
  check('snapshot copies state', !!name && fs.existsSync(path.join(dir, 'snapshots', name, 'state.json')));
  check('no automatic snapshot when a recent one exists', store.maybeSnapshot() === null);
  await findingShares();
  fs.rmSync(dir, { recursive: true, force: true });
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All file store tests passed');
})().catch(e => { console.error(e); process.exit(1); });
