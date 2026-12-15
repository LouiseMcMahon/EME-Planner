// The SQL store (server/store-sql.js) against the shared store contract, plus what only SQL has: per-user isolation, cascade delete, soft deletes,
// backup limit, racing saves. Runs on PGlite (PostgreSQL inside Node, in memory). Set EME_TEST_PG_URL to also run on a real PostgreSQL server,
// e.g. docker run --rm -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=eme_test -p 54329:5432 postgres:17 and
// EME_TEST_PG_URL=postgres://postgres:pw@127.0.0.1:54329/eme_test. The database name must contain "test": its tables are dropped first.
const { sql, eq } = require('drizzle-orm');
const { createDb } = require('../server/db/client.js');
const { createSqlStore } = require('../server/store-sql.js');
const T = require('../server/db/schema.js');
const { runContract } = require('./store-contract.js');
let fail = 0, label = '';
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + label + name + (extra ? ': ' + extra : '')); };
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]);

const memoryBlobs = () => { const m = new Map(); return { m, put: async (k, b) => { m.set(k, Buffer.from(b)); }, get: async k => m.get(k), del: async k => { m.delete(k); } }; };

const all = (...c) => c.every(Boolean);
const scanFor = id => ({ id, createdAt: '2026-01-01T00:00:00.000Z', label: 'L', source: 'scan', bin: 30, el: [1], ty: null, dp: null, tq: null, photo: null, lat: null, lon: null, meta: null });

async function revisions(db, a) {
  await a.putState(0, { lat: 1 });
  const [first, second] = await Promise.all([a.putState(1, { lat: 2 }), a.putState(1, { lat: 3 })]);
  check('two saves racing on one revision: exactly one wins', all([first, second].filter(r => r.conflict).length === 1, (await a.getState()).rev === 2));
  for (let i = 2; i < 40; i++) await a.putState(i, { n: i });
  const revs = (await db.select().from(T.stateBackup)).map(r => r.rev);
  check('at most 30 backups kept, the newest ones', all(revs.length === 30, Math.max(...revs) === 39, Math.min(...revs) === 10), String(revs.length));
}

async function softDeletes(db, blobs, a, sb, b) {
  await a.addScan(scanFor('x1')); await a.deleteScan('x1');
  const rows = await db.select().from(T.scans).where(eq(T.scans.id, 'x1'));
  check('a deleted scan stays in the table, marked deleted (soft delete)', all(rows.length === 1, rows[0].deletedAt !== null));
  await a.putPhoto('ph', jpg); await sb.putPhoto('ph', jpg); await b.putPhoto('ph', jpg);
  check('photos of different users and datasets use different objects', blobs.m.size === 3);
  await a.deletePhoto('ph');
  check('a deleted photo keeps its object until the purge job', all(blobs.m.size === 3, !(await a.hasPhoto('ph'))));
}

async function accountDeletion(db, store, blobs, b) {
  check('same dataset id every time for a user', all((await store.dataset(U1, false)).sandbox === false, (await db.select().from(T.datasets)).length === 3));
  await b.putState(0, { lat: 9 });
  const n = await store.deleteUser(U1), left = await db.select().from(T.users);
  check('deleting an account removes the user and everything under them', all(left.length === 1, left[0].id === U2, (await db.select().from(T.scans)).length === 0, (await db.select().from(T.state)).length === 1));
  check('deleting an account removes their photo objects only', all(n === 2, blobs.m.size === 1, [...blobs.m.keys()][0].includes(U2)));
  check('the other user is untouched', all((await b.getState()).data.lat === 9, await b.hasPhoto('ph')));
}

// Phone sign-in by QR code: one sealed sign-in per user, taken once, gone when it runs out or the account is deleted.
async function handoffs(db, store) {
  const a = await store.dataset(U1, false), b = await store.dataset(U2, false), now = Date.now();
  await a.putHandoff({ codeHash: 'h1', sealed: 'S1', expiresAt: now + 60000 });
  check('a handoff is stored as a hash and an opaque sealed value', all((await db.select().from(T.handoffs)).length === 1, (await db.select().from(T.handoffs))[0].codeHash === 'h1'));
  await a.putHandoff({ codeHash: 'h2', sealed: 'S2', expiresAt: now + 60000 });
  check('a new QR code replaces the user\'s earlier one', all((await db.select().from(T.handoffs)).length === 1, (await store.takeHandoff('h1', now)) === null, (await store.takeHandoff('h2', now)) === 'S2'));
  check('it can be taken only once', (await store.takeHandoff('h2', now)) === null);
  await a.putHandoff({ codeHash: 'h3', sealed: 'S3', expiresAt: now + 60000 });
  check('a code that has run out gives nothing, and an unknown code gives nothing', all((await store.takeHandoff('h3', now + 60000)) === null, (await store.takeHandoff('nope', now)) === null));
  await b.putHandoff({ codeHash: 'h4', sealed: 'S4', expiresAt: now + 60000 });
  check('users have their own', all((await store.takeHandoff('h4', now)) === 'S4', (await store.takeHandoff('h3', now)) === 'S3'));
  await a.putHandoff({ codeHash: 'h5', sealed: 'S5', expiresAt: now + 60000 });
  await store.deleteUser(U1);
  check('deleting the account removes a waiting handoff', (await store.takeHandoff('h5', now)) === null);
  await db.delete(T.users).where(eq(T.users.id, U2)); await store.dataset(U2, false);     // keep the later steps' state as it was
}

async function sharing(db, store) {
  const a = await store.dataset(U1, false), b = await store.dataset(U2, false);
  await a.putState((await a.getState()).rev, { lat: 51 });
  const s = await a.putShare({ label: 'A', bands: [144] }), found = await store.findShare(s.code);
  check('a link finds its share and the owner state', all(found.share.code === s.code, found.share.bands[0] === 144, found.state.data.lat === 51));
  const t = await b.putShare({ label: 'B', bands: [432] }), foundB = await store.findShare(t.code);
  check('a share with no saved state finds an empty state', all(foundB.share.label === 'B', foundB.state.data === null));
  check('an unknown code finds nothing', (await store.findShare('z'.repeat(22))) === null);
  await a.deleteShare();
  check('a stopped link finds nothing', (await store.findShare(s.code)) === null);
  await store.deleteUser(U2); await store.dataset(U2, false);
  check('deleting the account removes its share', all((await store.findShare(t.code)) === null, (await db.select().from(T.shares)).length === 0));
}

async function sqlSpecific(db, store, blobs) {
  const a = await store.dataset(U1, false), sb = await store.dataset(U1, true), b = await store.dataset(U2, false);
  await revisions(db, a); await softDeletes(db, blobs, a, sb, b); await accountDeletion(db, store, blobs, b);
}

async function run(name, options) {
  label = name + ': ';
  const { db, migrate, close } = createDb(options);
  if (options.driver === 'pg') await db.execute(sql`drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public`);
  await migrate();
  const blobs = memoryBlobs(), store = createSqlStore({ db, blobs });
  await runContract(check, await store.dataset(U1, false), await store.dataset(U2, false));
  await runContract(check, await store.dataset(U1, false), await store.dataset(U1, true));      // a user's sandbox is as separate as another user
  await handoffs(db, store); await sharing(db, store); await sqlSpecific(db, store, blobs);
  await close();
}

(async () => {
  await run('pglite', { driver: 'pglite' });
  const url = process.env.EME_TEST_PG_URL;
  if (url) {
    if (!/\/[^/]*test[^/]*$/i.test(url.split('?')[0])) throw new Error('EME_TEST_PG_URL must point at a database whose name contains "test"');
    await run('postgres', { driver: 'pg', url });
  } else console.log('(set EME_TEST_PG_URL to also run against a real PostgreSQL server)');
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All SQL store tests passed');
})().catch(e => { console.error(e); process.exit(1); });
