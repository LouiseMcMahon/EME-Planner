'use strict';
/* The small adaptors between the app and AWS. Each takes the SDK client and its command classes as arguments (the Lambda runtime provides the
 * SDK; tests pass fakes), so nothing here loads a package and everything can be tested.
 *   makeBlobs({ s3, cmds, bucket })              -> { put(key, buf), get(key) -> Buffer|undefined, del(key) }     photo objects
 *   makeJsonCache({ s3, cmds, bucket, key })     -> { read() -> object|null, write(obj) }                        the ionosphere maps (js: server/iono.js)
 *   makeCrypt({ kms, cmds, keyId })              -> { encrypt(text, userId), decrypt(text, userId) }             per-user QRZ login; user id is the KMS encryption context
 *   makeAccountDeleter({ idp, cmds, poolId })    -> async (userId) removes the Cognito user (the user id is the Cognito `sub`, found by filter)
 *   makeVerifiers({ verifier, poolId, clientId, region }) -> { verifyId, verifyAccess }  via aws-jwt-verify's CognitoJwtVerifier
 *   readSecretJson({ sm, cmds, id })             -> object */
const streamToBuffer = async body => Buffer.from(await body.transformToByteArray());
const notFound = e => e && (e.name === 'NoSuchKey' || e.name === 'NotFound' || (e.$metadata && e.$metadata.httpStatusCode === 404));

function makeBlobs({ s3, cmds, bucket }) {
  return {
    async put(key, buf) { await s3.send(new cmds.PutObjectCommand({ Bucket: bucket, Key: key, Body: buf, ContentType: 'image/jpeg' })); },
    async get(key) {
      try { return await streamToBuffer((await s3.send(new cmds.GetObjectCommand({ Bucket: bucket, Key: key }))).Body); } catch (e) { if (notFound(e)) return undefined; throw e; }
    },
    async del(key) { await s3.send(new cmds.DeleteObjectCommand({ Bucket: bucket, Key: key })); },
  };
}

function makeJsonCache({ s3, cmds, bucket, key }) {
  return {
    async read() {
      try { return JSON.parse((await streamToBuffer((await s3.send(new cmds.GetObjectCommand({ Bucket: bucket, Key: key }))).Body)).toString('utf8')); } catch (e) { if (notFound(e)) return null; throw e; }
    },
    async write(obj) { await s3.send(new cmds.PutObjectCommand({ Bucket: bucket, Key: key, Body: JSON.stringify(obj), ContentType: 'application/json' })); },
  };
}

function makeCrypt({ kms, cmds, keyId }) {
  const context = userId => ({ user: userId });
  return {
    async encrypt(text, userId) {
      const r = await kms.send(new cmds.EncryptCommand({ KeyId: keyId, Plaintext: Buffer.from(text, 'utf8'), EncryptionContext: context(userId) }));
      return Buffer.from(r.CiphertextBlob).toString('base64');
    },
    async decrypt(text, userId) {
      const r = await kms.send(new cmds.DecryptCommand({ KeyId: keyId, CiphertextBlob: Buffer.from(text, 'base64'), EncryptionContext: context(userId) }));
      return Buffer.from(r.Plaintext).toString('utf8');
    },
  };
}

// Cognito's Username for an app user is not always the sub, so look the user up by sub first.
function makeAccountDeleter({ idp, cmds, poolId }) {
  return async function deleteCognitoUser(sub) {
    const found = await idp.send(new cmds.ListUsersCommand({ UserPoolId: poolId, Filter: 'sub = "' + String(sub).replace(/[^0-9a-f-]/gi, '') + '"', Limit: 1 }));
    const u = found.Users && found.Users[0];
    if (u) await idp.send(new cmds.AdminDeleteUserCommand({ UserPoolId: poolId, Username: u.Username }));
  };
}

function makeVerifiers({ verifier, poolId, clientId }) {
  const access = verifier.create({ userPoolId: poolId, tokenUse: 'access', clientId });
  const id = verifier.create({ userPoolId: poolId, tokenUse: 'id', clientId });
  return { verifyAccess: t => access.verify(t), verifyId: t => id.verify(t) };
}

async function readSecretJson({ sm, cmds, id }) {
  const r = await sm.send(new cmds.GetSecretValueCommand({ SecretId: id }));
  return JSON.parse(r.SecretString);
}
module.exports = { makeBlobs, makeJsonCache, makeCrypt, makeAccountDeleter, makeVerifiers, readSecretJson };
