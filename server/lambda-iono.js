'use strict';
/* Scheduled (EventBridge, every 3 hours): refreshes the compact NOAA ionosphere maps in the cache bucket, so guests and users read a warm copy. */
const env = process.env;
const S3 = require('@aws-sdk/client-s3'), iono = require('./iono.js'), A = require('./aws.js');
exports.handler = async () => {
  const cache = A.makeJsonCache({ s3: new S3.S3Client({ region: env.AWS_REGION }), cmds: S3, bucket: env.CACHE_BUCKET, key: 'ionosphere-cache.json' });
  const maps = await iono.build();                      // always fetch fresh here
  await cache.write(maps);
  return { maps: maps.maps.length, latest: maps.latest };
};
