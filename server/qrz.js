'use strict';
/* QRZ callsign lookup (server side, so a QRZ password never reaches a browser).
 * createQrz({ url, creds }) where creds() returns { u, p } or null. QRZ's XML service needs a QRZ XML subscription to return grid / lat-lon.
 * Results are cached for 24 h, at most 500 callsigns. */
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

function createQrz({ url, creds, fetchFn = fetch }) {
  const state = { key: null, cache: new Map() };
  async function get(query) {
    const r = await fetchFn(url + '?' + query, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'eme-planner/1.0' } });
    if (!r.ok) throw err(502, 'QRZ returned HTTP ' + r.status);
    return r.text();
  }
  async function login() {
    const c = creds(); if (!c) throw err(503, 'QRZ is not configured');
    const x = await get('username=' + encodeURIComponent(c.u) + '&password=' + encodeURIComponent(c.p) + '&agent=eme-planner-1.0');
    const key = xmlTag(x, 'Key');
    if (!key) throw err(502, 'QRZ login failed' + (xmlTag(x, 'Error') ? ': ' + xmlTag(x, 'Error').slice(0, 80) : ''));
    state.key = key; return key;
  }
  function remember(call, v) { state.cache.set(call, { t: Date.now(), v }); if (state.cache.size > MAX_CACHE) state.cache.delete(state.cache.keys().next().value); }
  async function lookup(call) {
    const hit = state.cache.get(call); if (hit && Date.now() - hit.t < DAY) return hit.v;
    for (let attempt = 0; attempt < 2; attempt++) {
      const key = state.key || await login();
      const x = await get('s=' + encodeURIComponent(key) + '&callsign=' + encodeURIComponent(call));
      const e = xmlTag(x, 'Error');
      if (e && qrzExpired(e)) { state.key = null; continue; }     // expired key: log in again once
      if (e) throw lookupError(e);
      const v = qrzRecord(x, call);
      remember(call, v);
      return v;
    }
    throw err(502, 'QRZ session problem, try again');
  }
  return { configured: () => !!creds(), lookup };
}
module.exports = { createQrz, xmlTag, qrzRecord };
