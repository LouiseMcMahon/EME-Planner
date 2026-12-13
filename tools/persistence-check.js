// How good is "same time of day, N days earlier" as a stand-in for a day we have no map for?
// Downloads NOAA GloTEC maps (global public data; nothing about you is sent) for 06, 12 and 18 UT on consecutive days,
// then compares each with the same time N days earlier over 40-60 N, 20 W-20 E. Usage: node tools/persistence-check.js [firstDay YYYYMMDD] [days]
const I = require('../server/iono.js');
const first = process.argv[2] || '20261124', n = +(process.argv[3] || 10), maps = {};
const addDays = (s, k) => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10).replace(/-/g, ''); };
const url = (day, hh) => `https://services.swpc.noaa.gov/products/glotec/geojson_2d_urt/glotec_icao_${day}T${hh}0500Z.geojson`;
async function download() {
  for (let k = 0; k < n; k++) for (const hh of ['06', '12', '18']) {
    const day = addDays(first, k), r = await fetch(url(day, hh), { signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (r && r.ok) maps[day + hh] = I.compact(await r.json());
  }
}
// Grid cells over 40-60 N and 20 W-20 E.
function region() {
  const pts = [];
  for (let i = 0; i < 72; i++) {
    const la = -88.75 + 2.5 * i; if (la < 40 || la > 60) continue;
    for (let j = 0; j < 72; j++) { const lo = -177.5 + 5 * j; if (lo >= -20 && lo <= 20) pts.push(i * 72 + j); }
  }
  return pts;
}
// Mean absolute difference between two maps over the cells, as a fraction of the mean TEC of the first.
function relativeDifference(a, b, pts) {
  let s = 0, m = 0;
  for (const p of pts) { s += Math.abs(a.tec[p] - b.tec[p]) / 10; m += a.tec[p] / 10; }
  return s / m;
}
function errorsAtLag(lag, pts) {
  const r = [];
  for (const k of Object.keys(maps)) {
    const pk = addDays(k.slice(0, 8), -lag) + k.slice(8);
    if (maps[pk]) r.push(relativeDifference(maps[k], maps[pk], pts));
  }
  return r.sort((a, b) => a - b);
}
const pct = x => (100 * x).toFixed(0) + '%';
(async () => {
  await download();
  const pts = region();
  console.log('maps', Object.keys(maps).length);
  for (const lag of [1, 2, 3, 5, 7]) {
    const r = errorsAtLag(lag, pts);
    if (r.length) console.log('lag', lag, 'd: cases', r.length, 'median', pct(r[r.length >> 1]), '90th pct', pct(r[Math.floor(r.length * 0.9)]), 'max', pct(r[r.length - 1]));
  }
})();
