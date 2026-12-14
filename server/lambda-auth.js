'use strict';
/* Lambda entry for /auth/*: the sign-in with Cognito (server/auth.js). It holds the Cognito client secret and the cookie key, reads them once from
 * Secrets Manager, and never touches the database. Built by tools/build-lambda.js. */
const env = process.env;
const SM = require('@aws-sdk/client-secrets-manager');
const { CognitoJwtVerifier } = require('aws-jwt-verify');
const { createAuth } = require('./auth.js'), { createLambdaHandler } = require('./lambda.js'), A = require('./aws.js');

async function build() {
  const secret = await A.readSecretJson({ sm: new SM.SecretsManagerClient({ region: env.AWS_REGION }), cmds: SM, id: env.AUTH_SECRET_ARN });
  const { verifyAccess, verifyId } = A.makeVerifiers({ verifier: CognitoJwtVerifier, poolId: env.COGNITO_POOL_ID, clientId: env.COGNITO_CLIENT_ID });
  const auth = createAuth({ origin: env.APP_ORIGIN, cognitoDomain: env.COGNITO_DOMAIN, clientId: env.COGNITO_CLIENT_ID, clientSecret: secret.clientSecret,
    cookieKey: Buffer.from(secret.cookieKey, 'base64'), verifyAccess, verifyId });
  return createLambdaHandler({ auth, origin: env.APP_ORIGIN, store: {}, qrz: {}, iono: async () => { throw new Error('not served here'); } });
}
let handler;
const { guardOrigin } = require('./origin-guard.js');
exports.handler = guardOrigin(process.env.ORIGIN_SECRET, async event => { handler = handler || await build(); return handler(event); });
