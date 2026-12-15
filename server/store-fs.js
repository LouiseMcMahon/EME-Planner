'use strict';
/* File storage for the local server: JSON files under the data folder (see the layout at the top of server.js).
 * createFsStore(dataDir).dataset(sandbox) returns the store interface the routes use (routes.js). The SQL store (hosted version) implements
 * the same methods, all async:
 *   getState()                 -> { rev, updatedAt, data }   (rev 0 and data null when nothing is saved)
 *   putState(ifRev, data)      -> { rev, updatedAt } or { conflict: current } when ifRev is not the current revision; keeps a backup
 *   listScans()                -> full scan records          scanCount() -> number
 *   addScan(scan)              getScan(id) -> record or null       deleteScan(id) -> soft delete (kept in trash)
 *   hasPhoto(id) / photoCount() / putPhoto(id, buf) / getPhoto(id) -> Buffer / deletePhoto(id) -> soft delete
 *   reset()                    wipes the dataset (sandbox only; the routes check that)
 *   getQrzCreds()              -> { u, p } or null: the QRZ login. Here it comes from env EME_QRZ_USER / EME_QRZ_PASS or data/qrz.json (one person's server);
 *                                the hosted store keeps each user's own, encrypted, and also has putQrzCreds(u, p) and deleteQrzCreds()
 * Ids reaching the store have already been checked against /^[a-z0-9]{1,40}$/ by the routes. */
const fs = require('fs'), path = require('path');
const { newCode, sameCode } = require('./share.js');
const KEEP_BACKUPS = 30, KEEP_SNAPSHOTS = 30, KEEP_TRASH = 100, SNAPSHOT_EVERY = 6 * 3600 * 1000;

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

function paths(dir) {
  const d = { dir, STATE: path.join(dir, 'state.json'), SCANS: path.join(dir, 'scans'), BACKUPS: path.join(dir, 'backups'), TRASH: path.join(dir, 'trash'), PHOTOS: path.join(dir, 'photos'), SHARE: path.join(dir, 'share.json') };
  for (const p of [d.SCANS, d.BACKUPS, d.TRASH, d.PHOTOS]) fs.mkdirSync(p, { recursive: true });
  return d;
}

function stateOps(D) {
  const getState = () => readJSON(D.STATE, { rev: 0, updatedAt: null, data: null });
  return {
    getState: async () => getState(),
    async putState(ifRev, data) {
      const cur = getState();
      if (ifRev !== cur.rev) return { conflict: cur };
      if (cur.data) { fs.writeFileSync(path.join(D.BACKUPS, 'state-' + String(cur.rev).padStart(6, '0') + '-' + Date.now() + '.json'), JSON.stringify(cur)); pruneDir(D.BACKUPS, KEEP_BACKUPS); }
      const next = { rev: cur.rev + 1, updatedAt: new Date().toISOString(), data };
      writeJSON(D.STATE, next);
      return { rev: next.rev, updatedAt: next.updatedAt };
    },
  };
}

function scanOps(D) {
  const file = id => path.join(D.SCANS, id + '.json');
  return {
    listScans: async () => fs.readdirSync(D.SCANS).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(D.SCANS, f), null)).filter(Boolean),
    scanCount: async () => fs.readdirSync(D.SCANS).length,
    addScan: async scan => writeJSON(file(scan.id), scan),
    getScan: async id => (fs.existsSync(file(id)) ? readJSON(file(id), null) : null),
    // soft delete: move to trash, never lose a scan by accident
    async deleteScan(id) { fs.renameSync(file(id), path.join(D.TRASH, Date.now() + '-' + id + '.json')); pruneDir(D.TRASH, KEEP_TRASH); },
  };
}

function photoOps(D) {
  const file = id => path.join(D.PHOTOS, id + '.jpg');
  return {
    hasPhoto: async id => fs.existsSync(file(id)),
    photoCount: async () => fs.readdirSync(D.PHOTOS).length,
    async putPhoto(id, buf) { fs.writeFileSync(file(id) + '.tmp', buf); fs.renameSync(file(id) + '.tmp', file(id)); },
    getPhoto: async id => fs.readFileSync(file(id)),
    async deletePhoto(id) { fs.renameSync(file(id), path.join(D.TRASH, Date.now() + '-photo-' + id + '.jpg')); pruneDir(D.TRASH, KEEP_TRASH); },
  };
}

// The shareable sked page (see server/share.js): one per dataset, in share.json. Saving again keeps the same code.
function shareOps(D) {
  return {
    getShare: async () => readJSON(D.SHARE, null),
    async putShare({ label, bands }) {
      const cur = readJSON(D.SHARE, null), now = new Date().toISOString(), share = { code: cur ? cur.code : newCode(), label, bands, createdAt: cur ? cur.createdAt : now, updatedAt: now };
      writeJSON(D.SHARE, share);
      return share;
    },
    async deleteShare() { fs.rmSync(D.SHARE, { force: true }); },
  };
}

// QRZ login for the local server: env EME_QRZ_USER / EME_QRZ_PASS, or data/qrz.json {"username":"...","password":"..."}.
function qrzCredsFrom(dataDir) {
  return async () => {
    if (process.env.EME_QRZ_USER && process.env.EME_QRZ_PASS) return { u: process.env.EME_QRZ_USER, p: process.env.EME_QRZ_PASS };
    const j = readJSON(path.join(dataDir, 'qrz.json'), null);
    return j && j.username && j.password ? { u: String(j.username), p: String(j.password) } : null;
  };
}

function datasetStore(dir, sandbox, getQrzCreds) {
  const D = paths(dir);
  async function reset() {
    for (const d of [D.SCANS, D.BACKUPS, D.TRASH, D.PHOTOS]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
    fs.rmSync(D.STATE, { force: true }); fs.rmSync(D.SHARE, { force: true });
  }
  return Object.assign({ sandbox: !!sandbox, reset, getQrzCreds }, stateOps(D), scanOps(D), photoOps(D), shareOps(D));
}

// Snapshots of the real dataset (state + scans; photos are not copied). Used by the server every 6 h and at start-up.
function snapshotter(dataDir) {
  const SNAP_DIR = path.join(dataDir, 'snapshots'), D = paths(dataDir);
  function snapshot(reason) {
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
    return age > SNAPSHOT_EVERY ? snapshot('auto') : null;
  }
  return { snapshot, maybeSnapshot };
}

// The real dataset lives in dataDir, the sandbox in dataDir/sandbox: a sandbox request can never read or change the real one.
function createFsStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const datasets = new Map();
  function dataset(sandbox) {
    const dir = sandbox ? path.join(dataDir, 'sandbox') : dataDir;
    if (!datasets.has(dir)) datasets.set(dir, datasetStore(dir, sandbox, qrzCredsFrom(dataDir)));
    return datasets.get(dir);
  }
  dataset(false);
  // Whoever holds a link: the share and its owner's saved state, from the real dataset or the sandbox, or null. The sandbox folder is only looked at if it exists.
  async function findShare(code) {
    for (const sandbox of [false, true]) {
      if (sandbox && !fs.existsSync(path.join(dataDir, 'sandbox'))) return null;
      const D = dataset(sandbox), share = await D.getShare();
      if (share && sameCode(share.code, code)) return { share, state: await D.getState() };
    }
    return null;
  }
  return Object.assign({ dataset, findShare }, snapshotter(dataDir));
}
module.exports = { createFsStore, readJSON };
