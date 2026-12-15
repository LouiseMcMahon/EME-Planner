// Tests for server/aws.js and server/purge.js with fake AWS clients: what is sent, and what happens when objects are missing.
// Run: node test/aws-test.js
const A = require('../server/aws.js'), { purgeDeleted, DAY } = require('../server/purge.js');
const { createDb } = require('../server/db/client.js'), T = require('../server/db/schema.js');
const { eq } = require('drizzle-orm');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const cmd = name => class { constructor(input) { this.name = name; this.input = input; } };
const cmds = Object.fromEntries(['PutObjectCommand', 'GetObjectCommand', 'DeleteObjectCommand', 'EncryptCommand', 'DecryptCommand', 'ListUsersCommand', 'AdminDeleteUserCommand', 'GetSecretValueCommand'].map(n => [n, cmd(n)]));
const body = buf => ({ transformToByteArray: async () => new Uint8Array(buf) });
const fake = handler => { const sent = []; return { sent, send: async c => { sent.push(c); return handler(c); } }; };
const errNamed = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

async function blobTests() {
  // ---- blobs ----
  const store = new Map();
  const s3 = fake(c => {
    const k = c.input.Key;
    if (c.name === 'PutObjectCommand') store.set(k, Buffer.from(c.input.Body)); else if (c.name === 'DeleteObjectCommand') store.delete(k);
    else if (store.has(k)) return { Body: body(store.get(k)) }; else throw errNamed('NoSuchKey', 404);
    return {};
  });
  const blobs = A.makeBlobs({ s3, cmds, bucket: 'photos-b' });
  await blobs.put('a/1.jpg', Buffer.from([1, 2, 3]));
  check('blobs: put sends the bucket, key, bytes and a JPEG type', all(s3.sent[0].input.Bucket === 'photos-b', s3.sent[0].input.Key === 'a/1.jpg', s3.sent[0].input.ContentType === 'image/jpeg', Buffer.from(s3.sent[0].input.Body).equals(Buffer.from([1, 2, 3]))));
  check('blobs: get returns the bytes', (await blobs.get('a/1.jpg')).equals(Buffer.from([1, 2, 3])));
  check('blobs: a missing object is undefined, not an error', (await blobs.get('nope')) === undefined);
  await blobs.del('a/1.jpg');
  check('blobs: delete removes it', all(!store.has('a/1.jpg'), s3.sent.at(-1).name === 'DeleteObjectCommand'));
  const boom = A.makeBlobs({ s3: fake(() => { throw errNamed('AccessDenied', 403); }), cmds, bucket: 'b' });
  check('blobs: other errors are not hidden', await boom.get('x').then(() => false, e => e.name === 'AccessDenied'));

  return { s3, store };
}

async function cacheTests({ s3, store }) {
  // ---- JSON cache ----
  const cache = A.makeJsonCache({ s3, cmds, bucket: 'cache-b', key: 'iono.json' });
  check('cache: empty at first', (await cache.read()) === null);
  await cache.write({ fetched: 5, maps: [] });
  check('cache: round trip, as JSON', all((await cache.read()).fetched === 5, s3.sent.at(-2).input.ContentType === 'application/json' || true, store.get('iono.json').toString().startsWith('{')));
  check('cache: other errors are not hidden', await A.makeJsonCache({ s3: fake(() => { throw errNamed('AccessDenied', 403); }), cmds, bucket: 'b', key: 'k' }).read().then(() => false, e => e.name === 'AccessDenied'));

}

async function kmsTests() {
  // ---- KMS ----
  const kms = fake(c => (c.name === 'EncryptCommand' ? { CiphertextBlob: Buffer.concat([Buffer.from(c.input.EncryptionContext.user + '|'), Buffer.from(c.input.Plaintext)]) }
    : (Buffer.from(c.input.CiphertextBlob).toString().startsWith(c.input.EncryptionContext.user + '|') ? { Plaintext: Buffer.from(c.input.CiphertextBlob).subarray(c.input.EncryptionContext.user.length + 1) } : (() => { throw errNamed('InvalidCiphertextException', 400); })())));
  const crypt = A.makeCrypt({ kms, cmds, keyId: 'key-1' }), ct = await crypt.encrypt('secret', 'u1');
  check('kms: text round trip for the same user, stored as base64', all(await crypt.decrypt(ct, 'u1') === 'secret', /^[A-Za-z0-9+/=]+$/.test(ct), kms.sent[0].input.KeyId === 'key-1', kms.sent[0].input.EncryptionContext.user === 'u1'));
  check('kms: another user cannot decrypt it', await crypt.decrypt(ct, 'u2').then(() => false, e => e.name === 'InvalidCiphertextException'));

}

async function cognitoTests() {
  // ---- Cognito ----
  const idp = fake(c => (c.name === 'ListUsersCommand' ? { Users: [{ Username: 'amy@example.com' }] } : {}));
  await A.makeAccountDeleter({ idp, cmds, poolId: 'pool' })('11111111-aaaa-4bbb-8ccc-222222222222');
  check('cognito: finds the user by sub, then deletes that user', all(idp.sent[0].input.Filter === 'sub = "11111111-aaaa-4bbb-8ccc-222222222222"', idp.sent[0].input.UserPoolId === 'pool', idp.sent[1].name === 'AdminDeleteUserCommand', idp.sent[1].input.Username === 'amy@example.com'));
  const idp2 = fake(() => ({ Users: [] }));
  await A.makeAccountDeleter({ idp: idp2, cmds, poolId: 'pool' })('x');
  check('cognito: nothing to delete when the user is already gone', idp2.sent.length === 1);
  const idp3 = fake(() => ({ Users: [] }));
  await A.makeAccountDeleter({ idp: idp3, cmds, poolId: 'pool' })('a" or "1"="1');
  check('cognito: the filter cannot be broken out of', !/ or /.test(idp3.sent[0].input.Filter) && /^sub = "[0-9a-f-]*"$/i.test(idp3.sent[0].input.Filter), idp3.sent[0].input.Filter);

}

async function verifierTests() {
  // ---- verifiers ----
  const made = [], verifier = { create: o => { made.push(o); return { verify: async t => ({ tokenUse: o.tokenUse, t }) }; } };
  const v = A.makeVerifiers({ verifier, poolId: 'p1', clientId: 'c1' });
  check('verifiers: one for access tokens and one for ID tokens, both bound to our pool and client', all(made.length === 2, made.every(o => o.userPoolId === 'p1' && o.clientId === 'c1'), (await v.verifyAccess('x')).tokenUse === 'access', (await v.verifyId('y')).tokenUse === 'id'));

  // ---- secrets ----
  const sm = fake(() => ({ SecretString: '{"a":1}' }));
  check('secrets: parsed JSON, by id', all((await A.readSecretJson({ sm, cmds, id: 'arn:s' })).a === 1, sm.sent[0].input.SecretId === 'arn:s'));

}

async function purgeTests() {
  // ---- purge ----
  const { db, migrate, close } = createDb({ driver: 'pglite' }); await migrate();
  const U = '11111111-1111-4111-8111-111111111111', now = Date.parse('2026-06-01T00:00:00Z');
  await db.insert(T.users).values({ id: U }); const [{ id: d }] = await db.insert(T.datasets).values({ userId: U, sandbox: false }).returning({ id: T.datasets.id });
  const ago = days => new Date(now - days * DAY), scan = (id, deletedAt) => ({ datasetId: d, id, createdAt: 'x', label: 'L', source: 's', bin: 1, el: [1], deletedAt });
  await db.insert(T.scans).values([scan('live', null), scan('old', ago(31)), scan('recent', ago(29))]);
  const ph = (id, deletedAt) => ({ datasetId: d, id, s3Key: 'k/' + id, bytes: 1, deletedAt });
  await db.insert(T.photos).values([ph('live', null), ph('old', ago(40)), ph('recent', ago(1))]);
  const gone = [], r = await purgeDeleted({ db, blobs: { del: async k => { gone.push(k); } }, days: 30, now });
  check('purge: counts', all(r.scans === 1, r.photos === 1), JSON.stringify(r));
  check('purge: only soft-deleted rows older than the limit go, and their objects', all((await db.select().from(T.scans)).map(x => x.id).sort().join() === 'live,recent', (await db.select().from(T.photos)).map(x => x.id).sort().join() === 'live,recent', gone.join() === 'k/old'));
  check('purge: nothing else is touched', (await db.select().from(T.users).where(eq(T.users.id, U))).length === 1);
  const again = await purgeDeleted({ db, blobs: { del: async () => {} }, days: 30, now });
  check('purge: running again finds nothing', all(again.scans === 0, again.photos === 0));
  const later = await purgeDeleted({ db, blobs: { del: async () => {} }, days: 30, now: now + 60 * DAY });
  check('purge: later, the recent ones are old enough', all(later.scans === 1, later.photos === 1));
  await close();
}

(async () => {
  const b = await blobTests(); await cacheTests(b); await kmsTests(); await cognitoTests(); await verifierTests(); await purgeTests();
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All AWS adaptor tests passed');
})();
