'use strict';
/* Lambda entry for /api/*: wires the real AWS pieces into createLambdaHandler (server/lambda.js). All settings come from environment variables that
 * Terraform sets (infra/modules/api). The AWS SDK v3 clients come with the Lambda runtime. Built into one file by tools/build-lambda.js.
 * The app connects to the database as the restricted eme_app role (migration 0001); the sign-in routes are not served here (see lambda-auth.js). */
const env = process.env;
const S3 = require('@aws-sdk/client-s3'), KMS = require('@aws-sdk/client-kms'), IDP = require('@aws-sdk/client-cognito-identity-provider');
const { CognitoJwtVerifier } = require('aws-jwt-verify');
const { createDb } = require('./db/client.js'), { createSqlStore } = require('./store-sql.js'), { createAuth } = require('./auth.js');
const { createLambdaHandler } = require('./lambda.js'), { createQrz } = require('./qrz.js'), iono = require('./iono.js');
const A = require('./aws.js'), { createEvents } = require('./events.js');

function build() {
  const region = env.AWS_REGION, s3 = new S3.S3Client({ region });
  const { db } = createDb({ driver: 'data-api', region, database: env.DB_NAME, secretArn: env.DB_SECRET_ARN, resourceArn: env.DB_CLUSTER_ARN });
  const blobs = A.makeBlobs({ s3, cmds: S3, bucket: env.PHOTOS_BUCKET });
  const crypt = A.makeCrypt({ kms: new KMS.KMSClient({ region }), cmds: KMS, keyId: env.KMS_KEY_ARN });
  const store = createSqlStore({ db, blobs, crypt });
  const { verifyAccess, verifyId } = A.makeVerifiers({ verifier: CognitoJwtVerifier, poolId: env.COGNITO_POOL_ID, clientId: env.COGNITO_CLIENT_ID });
  const auth = createAuth({ origin: env.APP_ORIGIN, verifyAccess, verifyId });       // only sessionUser is used here: no code exchange, so no client secret or cookie key
  const deleteCognito = A.makeAccountDeleter({ idp: new IDP.CognitoIdentityProviderClient({ region }), cmds: IDP, poolId: env.COGNITO_POOL_ID });
  const cache = A.makeJsonCache({ s3, cmds: S3, bucket: env.CACHE_BUCKET, key: 'ionosphere-cache.json' });
  return createLambdaHandler({
    auth, origin: env.APP_ORIGIN, store, iono: () => iono.get(cache),
    events: createEvents({ db, secret: env.ORIGIN_SECRET }),       // visitor hashes are keyed with the origin secret, so only this deployment can make them
    qrz: createQrz({ url: 'https://xmldata.qrz.com/xml/current/' }),
    async deleteAccount(D) { await store.deleteUser(D.userId); await deleteCognito(D.userId); },
  });
}
let handler;
const { guardOrigin } = require('./origin-guard.js');
exports.handler = guardOrigin(env.ORIGIN_SECRET, event => { handler = handler || build(); return handler(event); });
