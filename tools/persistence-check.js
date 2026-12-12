// How good is "same time of day, N days earlier" as a stand-in for a day we have no map for?
// Downloads NOAA GloTEC maps (global public data; nothing about you is sent) for 06, 12 and 18 UT on consecutive days,
// then compares each with the same time N days earlier over 40-60 N, 20 W-20 E. Usage: node tools/persistence-check.js [firstDay YYYYMMDD] [days]
const I = require('../server/iono.js');
const first = process.argv[2] || '20261124', n = +(process.argv[3] || 10), maps = {};
const addDays = (s, k) => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10).replace(/-/g, ''); };
(async () => {
  for (let k = 0; k < n; k++) for (const hh of ['06', '12', '18']) {
    const day = addDays(first, k), r = await fetch(`https://services.swpc.noaa.gov/products/glotec/geojson_2d_urt/glotec_icao_${day}T${hh}0500Z.geojson`, { signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (r && r.ok) maps[day + hh] = I.compact(await r.json());
  }
  const pts = []; for (let i = 0; i < 72; i++) { const la = -88.75 + 2.5 * i; if (la < 40 || la > 60) continue; for (let j = 0; j < 72; j++) { const lo = -177.5 + 5 * j; if (lo >= -20 && lo <= 20) pts.push(i * 72 + j); } }
  console.log('maps', Object.keys(maps).length);
  for (const lag of [1, 2, 3, 5, 7]) {
    const r = []; for (const k of Object.keys(maps)) { const pk = addDays(k.slice(0, 8), -lag) + k.slice(8); if (!maps[pk]) continue; let s = 0, m = 0; for (const p of pts) { s += Math.abs(maps[k].tec[p] - maps[pk].tec[p]) / 10; m += maps[k].tec[p] / 10; } r.push(s / m); }
    r.sort((a, b) => a - b); if (r.length) console.log('lag', lag, 'd: cases', r.length, 'median', (100 * r[r.length >> 1]).toFixed(0) + '%', '90th pct', (100 * r[Math.floor(r.length * 0.9)]).toFixed(0) + '%', 'max', (100 * r[r.length - 1]).toFixed(0) + '%');
  }
})();
