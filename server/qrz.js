'use strict';
/* QRZ callsign lookup (server side, so a QRZ password never reaches a browser).
 * createQrz({ url }) -> { lookup(call, creds), verify(creds) } where creds is { u, p }: the signed-in user's own QRZ login. QRZ's XML service needs a QRZ XML subscription to return grid / lat-lon.
 * Session keys and results are kept per QRZ username (results for 24 h, at most 500), so one user's login is never used for another's lookups. */
const { httpError: err } = require('./errors.js');

const ENTITIES = [[/&amp;/g, '&'], [/&lt;/g, '<'], [/&gt;/g, '>'], [/&quot;/g, '"'], [/&#39;/g, "'"]];
const decode = s => ENTITIES.reduce((v, [re, ch]) => v.replace(re, ch), s);
const xmlTag = (x, t) => { const m = new RegExp('<' + t + '>([^<]*)</' + t + '>', 'i').exec(x); return m ? decode(m[1]).trim() : null; };
const DAY = 24 * 3600 * 1000, MAX_CACHE = 500;

// The reply we keep from a QRZ callsign page; throws 404 when it has no location at all.
function qrzRecord(x, call) {
  const lat = parseFloat(xmlTag(x, 'lat')), lon = parseFloat(xmlTag(x, 'lon')), grid = xmlTag(x, 'grid');
  if (!Number.isFinite(lat) && !grid) throw err(404, 'QRZ has no location for this callsign (the XML subscription is needed for grid and lat/lon)');
  const name = [xmlTag(x, 'fname'), xmlTag(x, 'name')].filter(Boolean).join(' ');
  return { call: (xmlTag(x, 'call') || call).toUpperCase(), name, grid: grid || null, lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null,
    geoloc: xmlTag(x, 'geoloc'), country: xmlTag(x, 'country') };
}
const qrzExpired = e => /session|invalid/i.test(e) && !/not found/i.test(e);
const lookupError = e => (/not found/i.test(e) ? err(404, 'Callsign not found on QRZ') : err(502, 'QRZ error: ' + e.slice(0, 80)));

function createQrz({ url, fetchFn = fetch }) {
  // QRZ takes the password in the request's query string, so it must only ever travel over https (a loopback address is allowed for tests).
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i.test(url)) throw new Error('the QRZ url must be https');
  const sessions = new Map(), cache = new Map();                       // sessions: username -> key;  cache: username|call -> { t, v }
  async function get(query) {
    const r = await fetchFn(url + '?' + query, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'eme-planner/1.0' } });
    if (!r.ok) throw err(502, 'QRZ returned HTTP ' + r.status);
    return r.text();
  }
  async function login(c) {
    const x = await get('username=' + encodeURIComponent(c.u) + '&password=' + encodeURIComponent(c.p) + '&agent=eme-planner-1.0');
    const key = xmlTag(x, 'Key');
    if (!key) throw err(502, 'QRZ login failed' + (xmlTag(x, 'Error') ? ': ' + xmlTag(x, 'Error').slice(0, 80) : ''));
    sessions.set(c.u, key); return key;
  }
  function remember(id, v) { cache.set(id, { t: Date.now(), v }); if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value); }
  async function lookup(call, c) {
    const id = c.u + '|' + call, hit = cache.get(id); if (hit && Date.now() - hit.t < DAY) return hit.v;
    for (let attempt = 0; attempt < 2; attempt++) {
      const key = sessions.get(c.u) || await login(c);
      const x = await get('s=' + encodeURIComponent(key) + '&callsign=' + encodeURIComponent(call));
      const e = xmlTag(x, 'Error');
      if (e && qrzExpired(e)) { sessions.delete(c.u); continue; }     // expired key: log in again once
      if (e) throw lookupError(e);
      const v = qrzRecord(x, call);
      remember(id, v);
      return v;
    }
    throw err(502, 'QRZ session problem, try again');
  }
  // Used when a user saves their login: a login that QRZ refuses is not kept.
  async function verify(c) {
    try { await login(c); } catch (e) { throw err(400, e.message.replace(/^QRZ login failed: ?/, 'QRZ refused this login: ') || 'QRZ refused this login'); }
  }
  return { lookup, verify };
}
module.exports = { createQrz, xmlTag, qrzRecord };
