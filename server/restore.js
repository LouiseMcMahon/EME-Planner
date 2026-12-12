/* Snapshot tool for EME Planner data.
 *   node server/restore.js list            show snapshots
 *   node server/restore.js snapshot        take a snapshot now
 *   node server/restore.js <name>          restore a snapshot (a safety snapshot of the current data is taken first)
 * Uses the same EME_DATA folder as the server (default ./data). Safe to run while the server is running.
 */
'use strict';
const fs = require('fs'), path = require('path');
const DATA = path.resolve(process.env.EME_DATA || path.join(__dirname, '..', 'data'));
const SNAP = path.join(DATA, 'snapshots'), SCANS = path.join(DATA, 'scans'), STATE = path.join(DATA, 'state.json');
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };

function snapshot(reason) {
  const scans = fs.existsSync(SCANS) ? fs.readdirSync(SCANS).filter(f => f.endsWith('.json')) : [];
  if (!fs.existsSync(STATE) && !scans.length) return null;
  const name = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '-' + reason, dir = path.join(SNAP, name);
  fs.mkdirSync(path.join(dir, 'scans'), { recursive: true });
  if (fs.existsSync(STATE)) fs.copyFileSync(STATE, path.join(dir, 'state.json'));
  for (const f of scans) fs.copyFileSync(path.join(SCANS, f), path.join(dir, 'scans', f));
  return name;
}
function list() {
  if (!fs.existsSync(SNAP)) return [];
  return fs.readdirSync(SNAP).sort().map(name => {
    const st = readJSON(path.join(SNAP, name, 'state.json'), null), sc = path.join(SNAP, name, 'scans');
    return { name, rev: st && st.rev, sites: st && st.data && st.data.sites ? st.data.sites.length : 0, scans: fs.existsSync(sc) ? fs.readdirSync(sc).length : 0 };
  });
}

const cmd = process.argv[2];
if (!cmd || cmd === 'list') {
  const l = list();
  if (!l.length) console.log('No snapshots yet.');
  l.forEach(s => console.log(s.name.padEnd(34), 'state rev', String(s.rev).padEnd(4), s.sites + ' sites,', s.scans + ' scans'));
} else if (cmd === 'snapshot') {
  console.log(snapshot('manual') || 'Nothing to snapshot yet.');
} else {
  const dir = path.join(SNAP, path.basename(cmd));
  if (!fs.existsSync(dir)) { console.error('No such snapshot: ' + cmd + '  (try: node server/restore.js list)'); process.exit(1); }
  const safety = snapshot('pre-restore'); if (safety) console.log('Current data saved first as: ' + safety);
  const snapState = readJSON(path.join(dir, 'state.json'), null), cur = readJSON(STATE, { rev: 0 });
  if (snapState) {   // always move the revision forward so devices see the restored data as newer
    snapState.rev = Math.max(cur.rev || 0, snapState.rev || 0) + 1; snapState.updatedAt = new Date().toISOString();
    fs.writeFileSync(STATE + '.tmp', JSON.stringify(snapState)); fs.renameSync(STATE + '.tmp', STATE);
  }
  fs.mkdirSync(SCANS, { recursive: true });
  for (const f of fs.readdirSync(SCANS)) if (f.endsWith('.json')) fs.unlinkSync(path.join(SCANS, f));
  const sc = path.join(dir, 'scans');
  if (fs.existsSync(sc)) for (const f of fs.readdirSync(sc)) fs.copyFileSync(path.join(sc, f), path.join(SCANS, f));
  console.log('Restored ' + path.basename(cmd) + '. Reload the app on each device and choose which version to keep if asked.');
}
