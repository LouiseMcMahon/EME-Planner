// Each user's own QRZ login and account deletion, through the Lambda entry on the SQL store (PGlite) with a fake QRZ service.
// The stand-in for KMS binds the ciphertext to the user id, as the real KMS encryption context does.
const crypto = require('crypto');
const { createDb } = require('../server/db/client.js');
const { createSqlStore } = require('../server/store-sql.js');
const { createLambdaHandler } = require('../server/lambda.js');
const { createQrz } = require('../server/qrz.js');
const { httpError } = require('../server/errors.js');
const T = require('../server/db/schema.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const ORIGIN = 'https://app.test', KEY = crypto.randomBytes(32);
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';

const crypt = {
  encrypt: async (text, uid) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv); c.setAAD(Buffer.from(uid)); const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); },
  decrypt: async (b64, uid) => { const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAAD(Buffer.from(uid)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
};
// Fake QRZ XML service: logins ann/pw1 and bob/pw2 are valid; a lookup works only with the session key its own login was given.
const seen = [];
const qrzFetch = async url => {
  const q = new URL(url).searchParams, xml = b => ({ ok: true, text: async () => '<QRZDatabase>' + b + '</QRZDatabase>' });
  seen.push(q.get('username') || 'lookup:' + q.get('s'));
  if (q.get('username')) return q.get('username') + '/' + q.get('password') === 'ann/pw1' || q.get('username') + '/' + q.get('password') === 'bob/pw2' ? xml('<Session><Key>K-' + q.get('username') + '</Key></Session>') : xml('<Session><Error>Username/password incorrect</Error></Session>');
  return xml('<Callsign><call>' + q.get('callsign') + '</call><grid>IO92ad</grid><lat>52.1</lat><lon>-1.5</lon></Callsign>');
};
const ev = (method, p, user, body) => ({ requestContext: { http: { method } }, rawPath: p.split('?')[0], rawQueryString: p.split('?')[1] || '', headers: Object.assign({ Authorization: 'session ' + user }, method === 'GET' ? {} : { 'X-EME-Request': '1', Origin: ORIGIN }), body: body === undefined ? undefined : JSON.stringify(body) });
const j = r => JSON.parse(r.body);

async function setup() {
  const { db, migrate, close } = createDb({ driver: 'pglite' });
  await migrate();
  const blobs = new Map(), store = createSqlStore({ db, crypt, blobs: { put: async (k, b) => { blobs.set(k, b); }, get: async k => blobs.get(k), del: async k => { blobs.delete(k); } } });
  const auth = { sessionUser: async req => { const m = /^session (\S+)$/.exec(req.headers.authorization || ''); if (!m) throw httpError(401, 'unauthorised'); return m[1]; } };
  const deleted = [];
  const handler = createLambdaHandler({ auth, origin: ORIGIN, store, qrz: createQrz({ url: 'https://qrz.test/xml/', fetchFn: qrzFetch }), iono: async () => ({}),
    deleteAccount: async D => { await store.deleteUser(D.userId); deleted.push(D.userId); } });
  return { db, close, blobs, store, handler, auth, deleted };
}

async function saving({ db, handler }) {
  let r = await handler(ev('GET', '/api/qrz', U1));
  check('no QRZ login saved yet', all(r.statusCode === 200, j(r).configured === false));
  r = await handler(ev('GET', '/api/qrz?call=G4ABC', U1));
  check('a lookup without a login says QRZ is not configured', all(r.statusCode === 503, j(r).error === 'QRZ is not configured'));
  r = await handler(ev('PUT', '/api/qrz/credentials', U1, { username: 'ann', password: 'wrong' }));
  check('a login QRZ refuses is not saved', all(r.statusCode === 400, /refused/.test(j(r).error), (await db.select().from(T.qrzCreds)).length === 0));
  r = await handler(ev('PUT', '/api/qrz/credentials', U1, { username: ' ', password: '' }));
  check('an empty login is refused', r.statusCode === 400);
  r = await handler(ev('PUT', '/api/qrz/credentials', U1, { username: 'ann', password: 'pw1' }));
  check('a valid login is saved', all(r.statusCode === 200, j(r).configured === true));
  const rows = await db.select().from(T.qrzCreds);
  check('it is stored encrypted: neither the username nor the password is in the table', all(rows.length === 1, !JSON.stringify(rows).includes('pw1'), !JSON.stringify(rows).includes('ann')));
  check('the password is never sent back', !r.body.includes('pw1'));
}

async function lookups({ db, handler }) {
  let r = await handler(ev('GET', '/api/qrz', U1));
  check('status now says configured (and nothing else)', all(j(r).configured === true, Object.keys(j(r)).join() === 'configured'));
  r = await handler(ev('GET', '/api/qrz?call=g4abc', U1));
  check('lookup uses that user\'s own login', all(r.statusCode === 200, j(r).grid === 'IO92ad', seen.includes('ann'), seen.includes('lookup:K-ann')));
  r = await handler(ev('GET', '/api/qrz', U2));
  check('another user is not configured by it', j(r).configured === false);
  r = await handler(ev('GET', '/api/qrz?call=G4ABC', U2));
  check('another user cannot use it', r.statusCode === 503);
  await handler(ev('PUT', '/api/qrz/credentials', U2, { username: 'bob', password: 'pw2' }));
  r = await handler(ev('GET', '/api/qrz?call=G4ABC', U2));
  check('each user\'s results come from their own session', all(r.statusCode === 200, seen.includes('lookup:K-bob')));
  let err; try { await crypt.decrypt((await db.select().from(T.qrzCreds)).find(x => x.userId === U1).ciphertext, U2); } catch (e) { err = e; }
  check('one user\'s stored login cannot be decrypted for another user id', !!err);
}

async function removing({ db, handler, store, blobs, auth, deleted }) {
  const rowOf = u => db.select().from(T.qrzCreds).then(a => a.find(x => x.userId === u));
  let r = await handler(ev('DELETE', '/api/qrz/credentials', U1));
  check('a user can remove their login', all(r.statusCode === 200, !(await rowOf(U1)), !!(await rowOf(U2))));
  await (await store.dataset(U1, false)).putPhoto('p1', Buffer.from([0xff, 0xd8, 0xff, 1]));
  await (await store.dataset(U1, false)).putState(0, { lat: 1 });
  r = await handler(ev('DELETE', '/api/account', U1));
  check('delete my account removes the user, their data and photo objects', all(r.statusCode === 200, deleted.join() === U1, (await db.select().from(T.users)).length === 1, blobs.size === 0));
  check('the other user is untouched', all(!!(await rowOf(U2)), (await db.select().from(T.users))[0].id === U2));
  const noHook = createLambdaHandler({ auth, origin: ORIGIN, store, qrz: {}, iono: async () => ({}) });
  r = await noHook(ev('DELETE', '/api/account', U2));
  check('without a deleteAccount hook the route does not exist', r.statusCode === 404);
}

for (const [u, ok] of [['https://xmldata.qrz.com/xml/current/', true], ['http://127.0.0.1:9/xml/', true], ['http://localhost:9/', true], ['http://xmldata.qrz.com/xml/', false], ['http://127.0.0.1.evil.test/', false], ['ftp://x/', false]]) {
  let threw = false; try { createQrz({ url: u }); } catch (e) { threw = true; }
  check('QRZ url ' + u + (ok ? ' is accepted' : ' is refused (the password must only travel over https)'), threw === !ok);
}
(async () => {
  const t = await setup();
  await saving(t); await lookups(t); await removing(t); await t.close();
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All per-user QRZ and account tests passed');
})().catch(e => { console.error(e); process.exit(1); });
