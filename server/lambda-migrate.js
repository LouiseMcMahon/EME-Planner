'use strict';
/* Run by the deploy script (and only by it): applies the database migrations as the database OWNER, then sets the restricted app role's password
 * from its secret. Invoked with no input. Returns { migrated: true }. */
const env = process.env;
const { sql } = require('drizzle-orm');
const SM = require('@aws-sdk/client-secrets-manager');
const { createDb } = require('./db/client.js'), A = require('./aws.js');
exports.handler = async () => {
  const { db, migrate, close } = createDb({ driver: 'data-api', region: env.AWS_REGION, database: env.DB_NAME, secretArn: env.DB_OWNER_SECRET_ARN, resourceArn: env.DB_CLUSTER_ARN });
  try {
    await migrate();
    const app = await A.readSecretJson({ sm: new SM.SecretsManagerClient({ region: env.AWS_REGION }), cmds: SM, id: env.DB_SECRET_ARN });
    await db.execute(sql`select eme_set_app_password(${app.password})`);
    return { migrated: true };
  } finally { await close(); }
};
