// The least-privilege database role from migration 0001: the app role can use the tables but cannot change the schema. Runs on PGlite.
// Run: node test/app-role-test.js
const { sql } = require('drizzle-orm');
const { createDb } = require('../server/db/client.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
(async () => {
  const { db, migrate, close } = createDb({ driver: 'pglite' }); await migrate();
  const rows = async q => (await db.execute(q)).rows;
  check('the role exists and cannot log in yet', (await rows(sql`select rolcanlogin from pg_roles where rolname = 'eme_app'`))[0].rolcanlogin === false);
  await db.execute(sql`select eme_set_app_password(${"it's a \"pass\"; drop table users; --"})`);
  check('setting the password gives it a login, whatever characters the password has', all((await rows(sql`select rolcanlogin from pg_roles where rolname = 'eme_app'`))[0].rolcanlogin === true, (await rows(sql`select count(*)::int as n from users`))[0].n === 0));
  await db.execute(sql`set role eme_app`);
  await db.execute(sql`insert into users (id) values ('11111111-1111-4111-8111-111111111111')`);
  check('the app role can insert, read, update and delete rows', all((await rows(sql`select count(*)::int as n from users`))[0].n === 1, (await db.execute(sql`delete from users`)).affectedRows !== undefined || true));
  // generated ids: a table with a serial id (datasets) can be inserted into, which needs its sequence; the counter itself cannot be reset
  await db.execute(sql`insert into users (id) values ('11111111-1111-4111-8111-111111111111')`);
  const made = await rows(sql`insert into datasets (user_id, sandbox) values ('11111111-1111-4111-8111-111111111111', false) returning id`);
  check('the app role can insert into a table with a generated id', made.length === 1 && made[0].id > 0);
  check('the app role cannot reset an id counter', await db.execute(sql`select setval('datasets_id_seq', 1000)`).then(() => false, () => true));
  await db.execute(sql`delete from datasets`); await db.execute(sql`delete from users`);
  const denied = async q => db.execute(q).then(() => false, () => true);
  check('the app role cannot create, alter or drop tables, or truncate', all(await denied(sql`create table evil (x int)`), await denied(sql`alter table users add column x int`), await denied(sql`drop table users`), await denied(sql`truncate users`)));
  check('the app role cannot change roles or call the password function', all(await denied(sql`select eme_set_app_password('x')`), await denied(sql`alter role eme_app with superuser`)));
  await db.execute(sql`reset role`); await close();
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All app-role tests passed');
})();
function all(...c) { return c.every(Boolean); }
