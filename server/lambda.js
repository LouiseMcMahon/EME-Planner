'use strict';
/* AWS entry for the API: turns an API Gateway (HTTP API, payload v2) event into the plain request routes.js expects, and its answer back.
 *   createLambdaHandler({ getUserId, store, qrz, iono }) -> async (event) => { statusCode, headers, body, isBase64Encoded }
 *   getUserId(req) -> the signed-in user's id (uuid), from a token that has been verified; throws a 401 error when there is none.
 *     It is injected so nothing here can be reached without it: the real one (session cookie checked with aws-jwt-verify) arrives with the sign-in phase.
 *   store: createSqlStore(...)   qrz, iono: as for createApi. The ionosphere maps are public (guests can use them); everything else needs a user. */
const { createApi } = require('./routes.js');
const { httpError: err } = require('./errors.js');
const MAX_BODY = 1024 * 1024;

const lowerKeys = h => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), v]));
const bodyBytes = event => (event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : Buffer.alloc(0));

function toRequest(event) {
  return {
    method: event.requestContext.http.method, path: event.rawPath, query: new URLSearchParams(event.rawQueryString || ''), headers: lowerKeys(event.headers),
    async json() {
      const b = bodyBytes(event);
      if (b.length > MAX_BODY) throw err(413, 'body too large');
      try { return b.length ? JSON.parse(b.toString('utf8')) : {}; } catch (e) { throw err(400, 'invalid JSON'); }
    },
    async raw(limit) {
      const b = bodyBytes(event);
      if (b.length > limit) throw err(413, 'file too large');
      return b;
    },
  };
}

function toResponse({ status, body, headers }) {
  const binary = Buffer.isBuffer(body), text = typeof body === 'string';
  const type = binary || text ? 'text/plain' : 'application/json; charset=utf-8';
  return { statusCode: status, headers: Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, headers),
    body: binary ? body.toString('base64') : (text ? body : JSON.stringify(body)), isBase64Encoded: binary };
}

function createLambdaHandler({ getUserId, store, qrz, iono }) {
  const authorise = async req => store.dataset(await getUserId(req), req.headers['x-eme-sandbox'] === '1');
  const api = createApi({ authorise, qrz, iono, publicIonosphere: true });
  return async function handler(event) {
    try { return toResponse(await api(toRequest(event))); } catch (e) {
      if (e.status) return toResponse({ status: e.status, body: { error: e.message } });
      console.error(e);     // never the request: it can carry tokens or coordinates
      return toResponse({ status: 500, body: { error: 'server error' } });
    }
  };
}
module.exports = { createLambdaHandler, toRequest, toResponse };
