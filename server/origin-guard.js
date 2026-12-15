'use strict';
/* Only CloudFront may call the API. API Gateway also has its own public address (https://<id>.execute-api...), which would let anyone skip the firewall
 * (WAF) that sits in front of CloudFront. CloudFront therefore adds a secret header to every request it forwards (infra/modules/edge), and this wrapper
 * refuses any request that does not carry it. With no secret configured it refuses everything (a missing setting must never mean "open").
 *   guardOrigin(secret, handler) -> handler that answers 403 unless the event has the x-origin-verify header equal to secret. */
const crypto = require('crypto');
const HEADER = 'x-origin-verify';

function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function guardOrigin(secret, handler) {
  const refused = { statusCode: 403, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'forbidden' }) };
  return async event => {
    const got = Object.entries((event && event.headers) || {}).find(([k]) => k.toLowerCase() === HEADER);
    if (!secret || !got || !same(got[1], secret)) return refused;
    return handler(event);
  };
}
module.exports = { guardOrigin, HEADER };
