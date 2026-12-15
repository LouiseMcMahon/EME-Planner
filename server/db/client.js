'use strict';
/* The ONLY file that loads a database driver (lint enforces it; see eslint.config.js). Everything else gets a Drizzle `db` from here, so moving off
 * Aurora later means changing this file only.
 *   createDb({ driver: 'data-api', region, database, secretArn, resourceArn })   Aurora through the RDS Data API (the hosted version)
 *   createDb({ driver: 'pg', url })                                              a real PostgreSQL server (tests against Docker)
 *   createDb({ driver: 'pglite', dataDir })                                      PostgreSQL running inside Node, in memory unless dataDir is given (unit tests)
 * Returns { db, migrate(), close() }. migrate() applies server/db/migrations; it must run with the owner role, never the app role. */
const path = require('path');
const { withResumeRetry } = require('./retry.js');
const MIGRATIONS = path.join(__dirname, 'migrations');

function pglite({ dataDir }) {
  const { PGlite } = require('@electric-sql/pglite');
  const { drizzle } = require('drizzle-orm/pglite');
  const { migrate } = require('drizzle-orm/pglite/migrator');
  const client = new PGlite(dataDir), db = drizzle({ client });
  return { db, migrate: () => migrate(db, { migrationsFolder: MIGRATIONS }), close: () => client.close() };
}

function pg({ url }) {
  const { Pool } = require('pg');
  const { drizzle } = require('drizzle-orm/node-postgres');
  const { migrate } = require('drizzle-orm/node-postgres/migrator');
  const pool = new Pool({ connectionString: url }), db = drizzle({ client: pool });
  return { db, migrate: () => migrate(db, { migrationsFolder: MIGRATIONS }), close: () => pool.end() };
}

// The SDK client is provided by the Lambda runtime. A paused database is woken by retrying the call (nothing has run yet).
function dataApi({ region, database, secretArn, resourceArn }) {
  const { RDSDataClient } = require('@aws-sdk/client-rds-data');
  const { drizzle } = require('drizzle-orm/aws-data-api/pg');
  const { migrate } = require('drizzle-orm/aws-data-api/pg/migrator');
  const client = new RDSDataClient({ region }), send = client.send.bind(client);
  client.send = (...args) => withResumeRetry(() => send(...args));
  const config = { database, secretArn, resourceArn }, db = drizzle(client, config);
  return { db, migrate: () => migrate(db, Object.assign({ migrationsFolder: MIGRATIONS }, config)), close: async () => client.destroy() };
}

const DRIVERS = { pglite, pg, 'data-api': dataApi };
function createDb(options) {
  const make = DRIVERS[options && options.driver];
  if (!make) throw new Error('unknown database driver: ' + (options && options.driver));
  return make(options);
}
module.exports = { createDb };
