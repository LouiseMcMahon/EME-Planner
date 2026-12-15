'use strict';
/* The scheduled clean-up of soft deletes: scans and photos a user deleted more than `days` ago are removed for good (photo objects too).
 *   purgeDeleted({ db, blobs, days, now }) -> { scans, photos }   (counts removed) */
const { and, isNotNull, lt, eq } = require('drizzle-orm');
const T = require('./db/schema.js');
const DAY = 86400e3;

async function purgeDeleted({ db, blobs, days = 30, now = Date.now() }) {
  const cutoff = new Date(now - days * DAY);
  const oldPhotos = await db.select({ d: T.photos.datasetId, id: T.photos.id, k: T.photos.s3Key }).from(T.photos).where(and(isNotNull(T.photos.deletedAt), lt(T.photos.deletedAt, cutoff)));
  for (const p of oldPhotos) {
    await blobs.del(p.k);
    await db.delete(T.photos).where(and(eq(T.photos.datasetId, p.d), eq(T.photos.id, p.id)));
  }
  const oldScans = await db.select({ d: T.scans.datasetId, id: T.scans.id }).from(T.scans).where(and(isNotNull(T.scans.deletedAt), lt(T.scans.deletedAt, cutoff)));
  for (const s of oldScans) await db.delete(T.scans).where(and(eq(T.scans.datasetId, s.d), eq(T.scans.id, s.id)));
  return { scans: oldScans.length, photos: oldPhotos.length };
}
module.exports = { purgeDeleted, DAY };
