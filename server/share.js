'use strict';
/* Sharing a sked page: what the owner chooses to publish, and the only part of their data a visitor is ever shown. Pure functions (apart from the
 * random code), so they can be tested without a server.
 *
 * A share is one per dataset: { code, label, bands, createdAt, updatedAt }. The code is the secret in the link (128 random bits, 22 characters); whoever has
 * the link can see the public view, and nobody else can. publicView() is read from the owner's saved settings each time the link is opened, so it follows
 * what they change, and it is built field by field from an allowlist: nothing else in their data (sites, scans, photos, QRZ login, exact coordinates) is
 * reachable through a link. The location is the centre of the 6-character Maidenhead square (about 5 km by 2.5 km), not the saved coordinates. */
const crypto = require('crypto');
const Loc = require('../js/locator.js');
const { isObj, finite } = require('./validate.js');

const CODE = /^[A-Za-z0-9_-]{22}$/, MAX_BANDS = 20, MAX_LABEL = 40;
const newCode = () => crypto.randomBytes(16).toString('base64url');
// Same-length codes compared without stopping at the first difference.
const sameCode = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// What the owner asked to publish: { label, bands } or { error }. Bands are frequencies in MHz, the same numbers the planner's band list uses.
function readOptions(b) {
  if (!isObj(b)) return { error: 'label and bands required' };
  const label = typeof b.label === 'string' ? b.label.trim() : null;
  if (label === null || label.length > MAX_LABEL) return { error: 'label must be text of at most ' + MAX_LABEL + ' characters' };
  const bands = b.bands;
  if (!Array.isArray(bands) || !bands.length || bands.length > MAX_BANDS || !bands.every(f => Number.isInteger(f) && f >= 30 && f <= 100000) || new Set(bands).size !== bands.length)
    return { error: 'bands must be 1 to ' + MAX_BANDS + ' different frequencies in MHz' };
  return { label, bands: bands.slice().sort((x, y) => x - y) };
}

const num = (v, lo, hi, dflt) => (finite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
const elevations = (a, n) => (Array.isArray(a) && a.length === n && a.every(v => finite(v) && v >= 0 && v <= 90) ? a.slice() : null);
// The obstruction profile: the elevation of the top edge of the obstructions in each direction, and what they are made of. Never the photo it came from.
function horizonOf(h) {
  const n = Array.isArray(h.el) ? h.el.length : 0, out = { bin: h.bin, el: h.el.slice() };
  if (Array.isArray(h.ty) && h.ty.length === n) out.ty = h.ty.slice();
  if (Array.isArray(h.dp) && h.dp.length === n) out.dp = h.dp.slice();
  const sb = elevations(h.sb, n); if (sb) out.sb = sb;
  return out;
}
// One band's antenna and radio figures: only the numbers the link budget uses.
function antennaOf(a) {
  const out = {};
  for (const k of ['gain', 'pw', 'txLoss', 'rxLoss', 'nf', 'beam', 'dish']) if (finite(a[k])) out[k] = a[k];
  if (typeof a.pol === 'string' && /^[a-z]{1,3}$/.test(a.pol)) out.pol = a.pol;
  return out;
}
const lossTableOf = t => (isObj(t) ? Object.fromEntries(Object.entries(t).filter(([k, v]) => /^[\w.-]{1,20}$/.test(k) && finite(v) && v >= 0 && v <= 60).slice(0, 40)) : {});

// What a visitor sees for share and the owner's saved settings (data), or null when the owner has no station saved yet.
function publicView(data, share) {
  if (!isObj(data) || !isObj(data.horizon) || !Array.isArray(data.horizon.el) || !finite(data.lat) || !finite(data.lon)) return null;
  const loc = Loc.latLonToLoc(data.lat, data.lon), c = Loc.locToLatLon(loc), ants = {};
  for (const f of share.bands) if (isObj(data.ants) && isObj(data.ants[f])) ants[f] = antennaOf(data.ants[f]);
  return { label: share.label, loc, lat: c.lat, lon: c.lon, bands: share.bands.slice(), ants,
    horizon: horizonOf(data.horizon), margin: num(data.margin, 0, 20, 1), minEl: num(data.minEl, 0, 90, 0), maxLoss: num(data.maxLoss, 0, 40, 3),
    season: ['auto', 'leaf', 'bare'].includes(data.season) ? data.season : 'auto', lossTable: lossTableOf(data.lossTable), updatedAt: share.updatedAt };
}
module.exports = { CODE, MAX_BANDS, MAX_LABEL, newCode, sameCode, readOptions, publicView };
