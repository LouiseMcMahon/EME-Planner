'use strict';
/* AWS entry for the API and the sign-in: turns an API Gateway (HTTP API, payload v2) event into the plain request routes.js expects, and its answer back.
 *   createLambdaHandler({ auth, origin, store, qrz, iono, deleteAccount }) -> async (event) => { statusCode, headers, cookies, body, isBase64Encoded }
 *   auth: createAuth(...) from auth.js. The user id for /api comes only from its verified session cookie; /auth/* are its sign-in routes.
 *   origin: the app's address (https://...). Every request that changes something must carry X-EME-Request: 1 and this Origin (see csrfOk in auth.js).
 *   store: createSqlStore(...)   qrz, iono: as for createApi (the ionosphere maps are public so guests can use them)
 *   events: createEvents(...) from events.js (anonymous usage counts)
 *   deleteAccount(D): removes the signed-in user's data and sign-in account. */
const { createApi } = require('./routes.js');
const { csrfOk } = require('./auth.js');
const { httpError: err } = require('./errors.js');
const MAX_BODY = 1024 * 1024;

const lowerKeys = h => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), v]));
const bodyBytes = event => (event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : Buffer.alloc(0));

function toRequest(event) {
  const headers = lowerKeys(event.headers);
  if (event.cookies && event.cookies.length) headers.cookie = event.cookies.join('; ');       // API Gateway v2 lifts cookies out of the headers
  return {
    method: event.requestContext.http.method, path: event.rawPath, query: new URLSearchParams(event.rawQueryString || ''), headers,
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

function toResponse({ status, body, headers, cookies }) {
  const binary = Buffer.isBuffer(body), text = typeof body === 'string';
  const type = binary || text ? 'text/plain' : 'application/json; charset=utf-8';
  const res = { statusCode: status, headers: Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, headers),
    body: binary ? body.toString('base64') : (text ? body : JSON.stringify(body)), isBase64Encoded: binary };
  if (cookies && cookies.length) res.cookies = cookies;
  return res;
}

function createLambdaHandler({ auth, origin, store, qrz, iono, deleteAccount, events = null }) {
  const authorise = async req => store.dataset(await auth.sessionUser(req), req.headers['x-eme-sandbox'] === '1');
  const api = createApi({ authorise, qrz, iono, publicIonosphere: true, ping: { auth: 'session' }, deleteAccount, takeHandoff: store.takeHandoff, events, findShare: store.findShare });
  const AUTH_ROUTES = { 'GET /auth/login': auth.login, 'GET /auth/callback': auth.callback, 'POST /auth/refresh': auth.refresh, 'POST /auth/logout': auth.logout, 'GET /auth/me': auth.me,
    'POST /auth/handoff/seal': auth.handoffSeal, 'POST /auth/handoff/redeem': auth.handoffRedeem };
  async function route(req) {
    if (!csrfOk(req, origin)) throw err(403, 'cross-site request refused');
    if (req.path.startsWith('/auth/')) {
      const h = AUTH_ROUTES[req.method + ' ' + req.path];
      if (!h) throw err(404, 'not found');
      return h(req);
    }
    return api(req);
  }
  return async function handler(event) {
    try { return toResponse(await route(toRequest(event))); } catch (e) {
      if (e.status) return toResponse({ status: e.status, body: { error: e.message } });
      console.error(e);     // never the request: it can carry tokens or coordinates
      return toResponse({ status: 500, body: { error: 'server error' } });
    }
  };
}
module.exports = { createLambdaHandler, toRequest, toResponse };
