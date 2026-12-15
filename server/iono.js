'use strict';
/* Global ionosphere maps for the Faraday-rotation estimate.
 * Source: NOAA Space Weather Prediction Center GloTEC (https://services.swpc.noaa.gov/products/glotec/): a global grid of vertical total electron
 * content (TECU) and F2-layer height, every 10 minutes, for roughly the last month. The files are global and public: this server downloads them
 * and nothing about you or your location is sent. We keep 8 maps, 3 hours apart, covering the last day, in a compact form (data/ionosphere-cache.json).
 * The map's quality_flag is NOT interpreted (we have not found its definition). */
const fs = require('fs'), path = require('path');
const NLON = 72, NLAT = 72, SPACING = 3 * 3600e3, COUNT = 8, MAX_AGE = 6 * 3600e3, TOL = 25 * 60e3;
const base = () => (process.env.EME_IONO_BASE || 'https://services.swpc.noaa.gov').replace(/\/$/, '');
async function getJson(url, ms) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'eme-planner/1.0' } });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url.replace(/^https?:\/\/[^/]+/, ''));
  const len = Number(r.headers.get('content-length') || 0); if (len > 20e6) throw new Error('file too large');
  return r.json();
}
// geojson FeatureCollection of 72 x 72 Points -> {tec: int16 x10, hm: km} arrays ordered lat-major (south to north), lon -177.5 .. 177.5
// The numbers in one GeoJSON point feature: throws on anything that is not a finite point with tec and hmF2.
function featureValues(x) {
  const c = x.geometry && x.geometry.coordinates, p = x.properties || {};
  if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !Number.isFinite(p.tec) || !Number.isFinite(p.hmF2)) throw new Error('bad feature');
  return { lon: c[0], lat: c[1], tec: p.tec, hm: p.hmF2 };
}
// Grid index and stored values for one feature; throws when the point is off the grid.
function featureCell(x) {
  const v = featureValues(x), i = Math.round((v.lat + 88.75) / 2.5), j = Math.round((v.lon + 177.5) / 5);
  if (i < 0 || i >= NLAT || j < 0 || j >= NLON) throw new Error('point off grid');
  return { k: i * NLON + j, tec: Math.round(v.tec * 10), hm: Math.round(v.hm) };
}
function compact(geo) {
  const f = geo && geo.features; if (!Array.isArray(f) || f.length !== NLON * NLAT) throw new Error('unexpected map size');
  const tec = new Array(NLON * NLAT).fill(null), hm = new Array(NLON * NLAT).fill(null);
  for (const x of f) { const c = featureCell(x); tec[c.k] = c.tec; hm[c.k] = c.hm; }
  if (tec.some(v => v === null)) throw new Error('map has gaps');
  return { tec, hm };
}
async function build() {
  const idx = await getJson(base() + '/products/glotec/geojson_2d_urt.json', 20000);
  if (!Array.isArray(idx) || !idx.length) throw new Error('empty index');
  const items = idx.map(r => ({ t: Date.parse(r.time_tag), url: r.url })).filter(r => Number.isFinite(r.t) && typeof r.url === 'string' && /^\/products\/glotec\/[\w./-]+\.geojson$/.test(r.url));
  if (!items.length) throw new Error('no usable maps in the index');
  const latest = Math.max(...items.map(r => r.t)), maps = [];
  for (let k = 0; k < COUNT; k++) {
    const want = latest - k * SPACING, it = items.reduce((b, r) => Math.abs(r.t - want) < Math.abs(b.t - want) ? r : b);
    if (Math.abs(it.t - want) > TOL) continue;
    try { maps.push(Object.assign({ t: it.t }, compact(await getJson(base() + it.url, 60000)))); } catch (e) { /* skip a bad map, keep the rest */ }
  }
  if (maps.length < 2) throw new Error('could not fetch enough maps');
  maps.sort((a, b) => a.t - b.t);
  return { fetched: Date.now(), source: 'NOAA SWPC GloTEC', latest, grid: { nlon: NLON, nlat: NLAT, lon0: -177.5, dlon: 5, lat0: -88.75, dlat: 2.5 }, scale: 10, maps };
}
// Where the compact maps are kept between requests: { read() -> Promise<object|null>, write(object) -> Promise }.
// fileCache is the local server's (data/ionosphere-cache.json); the hosted version keeps the same JSON as an S3 object.
function fileCache(dir) {
  const file = path.join(dir, 'ionosphere-cache.json');
  return {
    async read() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } },
    async write(obj) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj)); },
  };
}
let inflight = null;
async function get(cache) {
  const cached = await cache.read();
  if (cached && Date.now() - cached.fetched < MAX_AGE) return cached;
  inflight = inflight || build().finally(() => { inflight = null; });
  try { const fresh = await inflight; await cache.write(fresh); return fresh; }
  catch (e) { if (cached) return Object.assign({}, cached, { stale: true, error: String(e.message || e) }); throw e; }
}
module.exports = { get, fileCache, compact, build };
