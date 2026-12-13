'use strict';
/* The database schema: the single source of truth. `npm run db:generate` turns changes here into a new SQL migration in
 * server/db/migrations (committed and reviewed like code; never edited once applied).
 *
 * Everything a user owns hangs off a dataset (their real data, or their sandbox), and everything cascades from users, so deleting
 * an account is one DELETE on users (plus their photo objects in S3, see store-sql.js).
 * Timestamps the client sees (created_at, updated_at) are ISO-8601 text so they round-trip identically on every driver. */
const { pgTable, uuid, text, integer, bigint, bigserial, boolean, timestamp, jsonb, doublePrecision, primaryKey, unique, customType } = require('drizzle-orm/pg-core');

const bytea = customType({ dataType: () => 'bytea' });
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

// Each user's own QRZ login, encrypted with KMS before it reaches the database (used from phase 3).
const qrzCreds = pgTable('qrz_creds', {
  userId: uuid('user_id').primaryKey().references(() => users.id, cascade),
  ciphertext: bytea('ciphertext').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

module.exports = { users, datasets, state, stateBackup, scans, photos, qrzCreds };
