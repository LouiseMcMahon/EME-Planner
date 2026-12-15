'use strict';
/* The database schema: the single source of truth. `npm run db:generate` turns changes here into a new SQL migration in
 * server/db/migrations (committed and reviewed like code; never edited once applied).
 *
 * Everything a user owns hangs off a dataset (their real data, or their sandbox), and everything cascades from users, so deleting
 * an account is one DELETE on users (plus their photo objects in S3, see store-sql.js).
 * Timestamps the client sees (created_at, updated_at) are ISO-8601 text so they round-trip identically on every driver. */
const { pgTable, uuid, text, integer, bigint, bigserial, boolean, timestamp, jsonb, doublePrecision, primaryKey, unique } = require('drizzle-orm/pg-core');

const cascade = { onDelete: 'cascade' };

const users = pgTable('users', {
  id: uuid('id').primaryKey(),                       // the Cognito `sub`
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

const datasets = pgTable('datasets', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, cascade),
  sandbox: boolean('sandbox').notNull().default(false),
}, t => [unique('datasets_user_sandbox').on(t.userId, t.sandbox)]);

const datasetId = () => bigint('dataset_id', { mode: 'number' }).notNull().references(() => datasets.id, cascade);

const state = pgTable('state', {
  datasetId: datasetId().primaryKey(),
  rev: integer('rev').notNull(),
  updatedAt: text('updated_at').notNull(),
  data: jsonb('data').notNull(),
});

const stateBackup = pgTable('state_backup', {
  datasetId: datasetId(),
  rev: integer('rev').notNull(),
  savedAt: timestamp('saved_at', { withTimezone: true }).notNull().defaultNow(),
  data: jsonb('data').notNull(),
}, t => [primaryKey({ columns: [t.datasetId, t.rev] })]);

const scans = pgTable('scans', {
  datasetId: datasetId(),
  id: text('id').notNull(),
  createdAt: text('created_at').notNull(),
  label: text('label').notNull(),
  source: text('source').notNull(),
  bin: integer('bin').notNull(),
  el: jsonb('el').notNull(),
  ty: jsonb('ty'), dp: jsonb('dp'), tq: jsonb('tq'), photo: jsonb('photo'),
  lat: doublePrecision('lat'), lon: doublePrecision('lon'),
  meta: jsonb('meta'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),      // soft delete: purged after 30 days
}, t => [primaryKey({ columns: [t.datasetId, t.id] })]);

const photos = pgTable('photos', {
  datasetId: datasetId(),
  id: text('id').notNull(),
  s3Key: text('s3_key').notNull(),
  bytes: integer('bytes').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, t => [primaryKey({ columns: [t.datasetId, t.id] })]);

// Each user's own QRZ login, encrypted with KMS (bound to the user id) before it reaches the database; base64 text so every driver treats it the same.
const qrzCreds = pgTable('qrz_creds', {
  userId: uuid('user_id').primaryKey().references(() => users.id, cascade),
  ciphertext: text('ciphertext').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// A phone sign-in waiting to be scanned (one per user, replaced each time a new QR code is shown). Only a hash of the code in the QR is kept, and the sealed
// sign-in (opaque here: only the sign-in service holds the key). Deleted when used; also gone when it expires or the account is deleted.
const handoffs = pgTable('handoffs', {
  userId: uuid('user_id').primaryKey().references(() => users.id, cascade),
  codeHash: text('code_hash').notNull().unique(),
  sealed: text('sealed').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

// A shareable sked page: one per dataset. The code is the secret in the link; what a visitor sees is built from the owner's saved settings each time
// (server/share.js), so only the label and the chosen bands are kept here.
const shares = pgTable('shares', {
  datasetId: datasetId().primaryKey(),
  code: text('code').notNull().unique(),
  label: text('label').notNull(),
  bands: jsonb('bands').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// Anonymous visitor counting: one row per visitor per day, a keyed hash of address and browser that cannot be turned back into either (server/events.js).
// Only used to tell a first visit today from a repeat; deleted after two days. Not linked to users.
const visitorDays = pgTable('visitor_days', {
  day: text('day').notNull(),
  hash: text('hash').notNull(),
}, t => [primaryKey({ columns: [t.day, t.hash] })]);

module.exports = { users, datasets, state, stateBackup, scans, photos, qrzCreds, handoffs, visitorDays, shares };
