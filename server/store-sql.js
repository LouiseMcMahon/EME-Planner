'use strict';
/* The hosted store: PostgreSQL through Drizzle, with photo bytes in a blob store (S3). Same interface as store-fs.js, but one per user:
 *   createSqlStore({ db, blobs }).dataset(userId, sandbox)  -> Promise of the dataset (the user's real data, or their sandbox)
 *   createSqlStore(...).deleteUser(userId)                  -> removes the account's rows and photo objects (delete my account)
 * blobs is { put(key, buf), get(key) -> Buffer, del(key) }.
 * crypt is { encrypt(text, userId) -> Promise<text>, decrypt(text, userId) -> Promise<text> } (KMS, with the user id as encryption context): a QRZ login stored
 * for one user cannot be decrypted for another. Every query is scoped by the dataset id found from the (verified) user id. */
const { eq, and, isNull, sql, count, lte, gt } = require('drizzle-orm');
const T = require('./db/schema.js');
const { newCode } = require('./share.js');
const KEEP_BACKUPS = 30;

// The dataset's id, creating the user and the dataset the first time they are seen.
async function datasetId(db, userId, sandbox) {
  await db.insert(T.users).values({ id: userId }).onConflictDoNothing();
  const [row] = await db.insert(T.datasets).values({ userId, sandbox })
    .onConflictDoUpdate({ target: [T.datasets.userId, T.datasets.sandbox], set: { sandbox } }).returning({ id: T.datasets.id });
  return row.id;
}

const stateOf = r => (r ? { rev: r.rev, updatedAt: r.updatedAt, data: r.data } : { rev: 0, updatedAt: null, data: null });
const stateRow = (q, id) => q.select().from(T.state).where(eq(T.state.datasetId, id));

// Saves inside a transaction; null when ifRev is not the current revision. The first save (ifRev 0) wins a race by inserting; later ones lock the row.
async function save(tx, id, ifRev, data) {
  const updatedAt = new Date().toISOString();
  if (ifRev === 0) {
    const ins = await tx.insert(T.state).values({ datasetId: id, rev: 1, updatedAt, data }).onConflictDoNothing().returning({ rev: T.state.rev });
    return ins.length ? { rev: 1, updatedAt } : null;
  }
  const [cur] = await stateRow(tx, id).for('update');
  if (!cur || cur.rev !== ifRev) return null;
  await tx.insert(T.stateBackup).values({ datasetId: id, rev: cur.rev, data: cur.data }).onConflictDoNothing();
  await tx.delete(T.stateBackup).where(and(eq(T.stateBackup.datasetId, id), lte(T.stateBackup.rev, cur.rev - KEEP_BACKUPS)));
  await tx.update(T.state).set({ rev: ifRev + 1, updatedAt, data }).where(eq(T.state.datasetId, id));
  return { rev: ifRev + 1, updatedAt };
}

function stateOps(db, id) {
  const getState = async () => stateOf((await stateRow(db, id))[0]);
  return { getState, async putState(ifRev, data) { return (await db.transaction(tx => save(tx, id, ifRev, data))) || { conflict: await getState() }; } };
}

const FIELDS = ['id', 'createdAt', 'label', 'source', 'bin', 'el', 'ty', 'dp', 'tq', 'photo', 'lat', 'lon', 'meta'];
const pick = (from, id) => Object.assign(id === undefined ? {} : { datasetId: id }, ...FIELDS.map(f => ({ [f]: from[f] })));
const liveScan = (id, scanId) => and(eq(T.scans.datasetId, id), isNull(T.scans.deletedAt), scanId === undefined ? undefined : eq(T.scans.id, scanId));

function scanOps(db, id) {
  const live = scanId => db.select().from(T.scans).where(liveScan(id, scanId));
  return {
    listScans: async () => (await live()).map(r => pick(r)),
    scanCount: async () => (await db.select({ n: count() }).from(T.scans).where(liveScan(id)))[0].n,
    async addScan(scan) { await db.insert(T.scans).values(pick(scan, id)); },
    getScan: async scanId => { const [r] = await live(scanId); return r ? pick(r) : null; },
    async deleteScan(scanId) { await db.update(T.scans).set({ deletedAt: sql`now()` }).where(liveScan(id, scanId)); },   // soft delete; purged after 30 days
  };
}

function photoOps(db, id, blobs, prefix) {
  const liveRow = photoId => and(eq(T.photos.datasetId, id), isNull(T.photos.deletedAt), photoId === undefined ? undefined : eq(T.photos.id, photoId));
  const key = photoId => prefix + '/' + photoId + '.jpg';
  return {
    hasPhoto: async photoId => (await db.select({ id: T.photos.id }).from(T.photos).where(liveRow(photoId))).length > 0,
    photoCount: async () => (await db.select({ n: count() }).from(T.photos).where(liveRow()))[0].n,
    async putPhoto(photoId, buf) {
      await blobs.put(key(photoId), buf);
      const row = { datasetId: id, id: photoId, s3Key: key(photoId), bytes: buf.length };
      await db.insert(T.photos).values(row).onConflictDoUpdate({ target: [T.photos.datasetId, T.photos.id], set: { bytes: buf.length, deletedAt: null } });
    },
    getPhoto: photoId => blobs.get(key(photoId)),
    async deletePhoto(photoId) { await db.update(T.photos).set({ deletedAt: sql`now()` }).where(liveRow(photoId)); },   // object kept until the purge job (and S3 versioning)
  };
}

function resetOps(db, id, blobs) {
  return async function reset() {
    const keys = (await db.select({ k: T.photos.s3Key }).from(T.photos).where(eq(T.photos.datasetId, id))).map(r => r.k);
    for (const t of [T.state, T.stateBackup, T.scans, T.photos, T.shares]) await db.delete(t).where(eq(t.datasetId, id));
    for (const k of keys) await blobs.del(k);
  };
}

// The shareable sked page: one per dataset. Saving again keeps the same code, so the link does not change; stopping and starting again makes a new one.
const shareOf = r => ({ code: r.code, label: r.label, bands: r.bands, createdAt: r.createdAt, updatedAt: r.updatedAt });
function shareOps(db, id) {
  return {
    async getShare() { const [r] = await db.select().from(T.shares).where(eq(T.shares.datasetId, id)); return r ? shareOf(r) : null; },
    async putShare({ label, bands }) {
      const now = new Date().toISOString();
      const [r] = await db.insert(T.shares).values({ datasetId: id, code: newCode(), label, bands, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({ target: T.shares.datasetId, set: { label, bands, updatedAt: now } }).returning();
      return shareOf(r);
    },
    async deleteShare() { await db.delete(T.shares).where(eq(T.shares.datasetId, id)); },
  };
}
// Whoever holds a link: the share and its owner's saved state, or null for a code nobody has.
async function findShare(db, code) {
  const [r] = await db.select({ share: T.shares, state: T.state }).from(T.shares).leftJoin(T.state, eq(T.state.datasetId, T.shares.datasetId)).where(eq(T.shares.code, code));
  return r ? { share: shareOf(r.share), state: stateOf(r.state) } : null;
}

function qrzOps(db, crypt, userId) {
  return {
    async getQrzCreds() {
      const [row] = await db.select().from(T.qrzCreds).where(eq(T.qrzCreds.userId, userId));
      if (!row) return null;
      const j = JSON.parse(await crypt.decrypt(row.ciphertext, userId));
      return { u: j.u, p: j.p };
    },
    async putQrzCreds(u, p) {
      const ciphertext = await crypt.encrypt(JSON.stringify({ u, p }), userId);
      await db.insert(T.qrzCreds).values({ userId, ciphertext }).onConflictDoUpdate({ target: T.qrzCreds.userId, set: { ciphertext, updatedAt: sql`now()` } });
    },
    async deleteQrzCreds() { await db.delete(T.qrzCreds).where(eq(T.qrzCreds.userId, userId)); },
  };
}

// Phone sign-in by QR code: keep one sealed sign-in per user until it is taken once or runs out.
function handoffOps(db, userId) {
  return {
    async putHandoff({ codeHash, sealed, expiresAt }) {
      const row = { codeHash, sealed, expiresAt: new Date(expiresAt) };
      await db.insert(T.handoffs).values(Object.assign({ userId }, row)).onConflictDoUpdate({ target: T.handoffs.userId, set: row });
    },
  };
}
// The sealed sign-in for a code, once: it is deleted as it is read, so a second scan gets nothing. null when unknown or run out.
async function takeHandoff(db, codeHash, now = Date.now()) {
  const rows = await db.delete(T.handoffs).where(and(eq(T.handoffs.codeHash, codeHash), gt(T.handoffs.expiresAt, new Date(now)))).returning({ sealed: T.handoffs.sealed });
  return rows.length ? rows[0].sealed : null;
}

function createSqlStore({ db, blobs, crypt }) {
  async function dataset(userId, sandbox) {
    const id = await datasetId(db, userId, !!sandbox), prefix = 'photos/' + userId + '/' + (sandbox ? 'sandbox' : 'real');
    return Object.assign({ sandbox: !!sandbox, userId, reset: resetOps(db, id, blobs) }, stateOps(db, id), scanOps(db, id), photoOps(db, id, blobs, prefix), shareOps(db, id), qrzOps(db, crypt, userId), handoffOps(db, userId));
  }
  async function deleteUser(userId) {
    const rows = await db.select({ k: T.photos.s3Key }).from(T.photos).innerJoin(T.datasets, eq(T.photos.datasetId, T.datasets.id)).where(eq(T.datasets.userId, userId));
    await db.delete(T.users).where(eq(T.users.id, userId));          // cascades to datasets, state, backups, scans, photo rows and QRZ credentials
    for (const r of rows) await blobs.del(r.k);
    return rows.length;
  }
  return { dataset, deleteUser, findShare: code => findShare(db, code), takeHandoff: (codeHash, now) => takeHandoff(db, codeHash, now) };
}
module.exports = { createSqlStore };
