'use strict';
/* Checks on what a client sends to the backend: the shape and range of the settings (state) and of an obstruction profile (horizon).
 * Pure functions, no file or network access, so they can be tested on their own (test/server-test.js drives them through the API). */
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = v => typeof v === 'number' && Number.isFinite(v);
const inRange = (v, lo, hi) => finite(v) && v >= lo && v <= hi;
const absAtMost = (v, m) => finite(v) && Math.abs(v) <= m;
const optional = (v, ok) => v === undefined || v === null || ok(v);
const arrayOf = (len, ok) => v => Array.isArray(v) && v.length === len && v.every(ok);
const MODE_IDS = require('../js/wsjtmodes.js').MODES.map(m => m.id);   // the modes the page offers
const PHOTO_ID = /^[a-z0-9]{1,40}$/;

// photo: reference to a stored panorama image and the elevation range its rows cover
const validPhoto = p => isObj(p) && typeof p.id === 'string' && PHOTO_ID.test(p.id) && finite(p.elMin) && finite(p.elMax) &&
  p.elMin >= -90 && p.elMax <= 90 && p.elMin < p.elMax;
// bin width in degrees (divides 360) and one elevation per bin
const validBins = h => Number.isInteger(h.bin) && h.bin >= 1 && h.bin <= 30 && 360 % h.bin === 0 && Array.isArray(h.el) &&
  h.el.length === 360 / h.bin && h.el.every(v => inRange(v, 0, 90));
function validHorizon(h) {
  if (!isObj(h) || !validBins(h)) return false;
  const n = h.el.length;
  // ty: obstruction type per bin (0 solid, 1 deciduous foliage, 2 evergreen foliage); dp: foliage depth in metres per bin (0 = default depth);
  // tq: how sure each type is (-1 not assessed, 0..100 automatic guess confidence %, 101 confirmed by the user)
  return optional(h.ty, arrayOf(n, v => v === 0 || v === 1 || v === 2)) && optional(h.dp, arrayOf(n, v => inRange(v, 0, 60))) &&
    optional(h.tq, arrayOf(n, v => Number.isInteger(v) && v >= -1 && v <= 101)) && optional(h.photo, validPhoto);
}

const num = (v, lo, hi) => optional(v, x => inRange(x, lo, hi));
const validSite = s => isObj(s) && typeof s.id === 'string' && /^[a-z0-9]{1,30}$/.test(s.id) && typeof s.name === 'string' && s.name.length < 80 &&
  absAtMost(s.lat, 90) && absAtMost(s.lon, 180) && validHorizon(s.horizon);
const validAntenna = ([k, a]) => /^\d{2,6}$/.test(k) && isObj(a) && num(a.gain, -10, 80) && num(a.pw, 0, 100000) && num(a.txLoss, 0, 30) &&
  num(a.rxLoss, 0, 30) && num(a.nf, 0, 20) && num(a.beam, 0, 90) && num(a.dish, 0, 100);
const validLink = l => isObj(l) && MODE_IDS.includes(l.mode) && ['base', 'custom'].includes(l.partner) && num(l.bw, 0.1, 10000) &&
  num(l.snr, -60, 60) && num(l.pGain, -10, 80) && num(l.pPw, 0, 100000);
const validTagModel = m => isObj(m) && Array.isArray(m.w) && m.w.length === 3 && m.w.every(r => Array.isArray(r) && r.length === 8 && r.every(v => absAtMost(v, 50)));
const CALLSIGN = /^[A-Z0-9]{1,4}\/?[A-Z0-9]{1,8}(\/[A-Z0-9]{1,4})?$/;   // the same shape js/authflow.js and routes.js accept
const validStation = s => isObj(s) && typeof s.name === 'string' && s.name.length < 80 && finite(s.lat) && finite(s.lon);

// [key, message, test, null allowed]: a key that is present must pass its test. Checked in this order; the first failure is reported.
const RULES = [
  ['horizon', 'bad horizon', validHorizon],
  ['lat', 'bad lat', v => absAtMost(v, 90)],
  ['lon', 'bad lon', v => absAtMost(v, 180)],
  ['sites', 'bad sites', v => Array.isArray(v) && v.length <= 50 && v.every(validSite)],
  ['activeSite', 'bad activeSite', v => typeof v === 'string', true],
  ['beam', 'bad beam', v => inRange(v, 0, 90)],
  ['ants', 'bad ants', v => isObj(v) && Object.keys(v).length <= 20 && Object.entries(v).every(validAntenna)],
  ['link', 'bad link', validLink],
  ['faraday', 'bad faraday', v => typeof v === 'boolean'],
  ['maxLoss', 'bad maxLoss', v => inRange(v, 0, 40)],
  ['season', 'bad season', v => ['auto', 'leaf', 'bare'].includes(v)],
  ['lossTable', 'bad lossTable', v => isObj(v) && Object.values(v).every(x => inRange(x, 0, 60))],
  ['tagModel', 'bad tagModel', validTagModel, true],
  ['callsign', 'bad callsign', v => typeof v === 'string' && (v === '' || (v.length <= 15 && CALLSIGN.test(v)))],
  ['stations', 'bad stations', v => Array.isArray(v) && v.length <= 200 && v.every(validStation)]
];
// null when the state is acceptable, otherwise the message for the first thing wrong with it
function validState(d) {
  if (!isObj(d)) return 'data must be an object';
  for (const [key, msg, ok, nullOk] of RULES) {
    const v = d[key];
    if (v === undefined || (nullOk && v === null)) continue;
    if (!ok(v)) return msg;
  }
  return null;
}
module.exports = { validHorizon, validState, isObj, finite };
