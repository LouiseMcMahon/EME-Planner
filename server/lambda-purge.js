'use strict';
/* Scheduled (EventBridge, daily): removes scans and photos that were deleted more than 30 days ago, for good. */
const env = process.env;
const S3 = require('@aws-sdk/client-s3');
const { createDb } = require('./db/client.js'), { purgeDeleted } = require('./purge.js'), A = require('./aws.js'), { createEvents } = require('./events.js');
exports.handler = async () => {
  const { db, close } = createDb({ driver: 'data-api', region: env.AWS_REGION, database: env.DB_NAME, secretArn: env.DB_SECRET_ARN, resourceArn: env.DB_CLUSTER_ARN });
  try {
    const events = createEvents({ db }), visitors = await events.purge(2), users = await events.countUsers();        // old visitor hashes (deleting them needs no secret); accounts for the dashboard
    return Object.assign(await purgeDeleted({ db, blobs: A.makeBlobs({ s3: new S3.S3Client({ region: env.AWS_REGION }), cmds: S3, bucket: env.PHOTOS_BUCKET }), days: 30 }), { visitors, users });
  } finally { await close(); }
};
