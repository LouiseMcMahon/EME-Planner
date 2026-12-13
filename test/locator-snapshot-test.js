// Exact results of js/locator.js (Maidenhead locators and "lat, lon" text), compared with stored snapshots (see test/snap.js).
// Run: node test/locator-snapshot-test.js
const L = require('../js/locator.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const snap = require('./snap.js')(check);
const locs = ['IO91', 'io91', 'IO91wm', 'io91WM', 'IO91wm55', 'IO91wm5', 'AA00', 'RR99', 'AA00aa', 'RR99xx', 'RR99xx99', 'AA00AA00', 'SA00', 'AS00', 'IO9', 'IO91w', 'IO91wmX', 'IO91ym', 'IO91wy', 'JN58td', 'FN31pr', 'QF22', 'IO 91', ' IO91wm ', '', 'io91wm55 ', 'IO91wm5x', 'IO91wm555', '1091', 'IO9a', 'IOab', '\nIO91\n', 'Ir99xx99', 'xIO91', 'zzIO91wm', 'x IO91', 'ZIO91wm55', 'rR99XX99', 'AA00xx', 'AA00xx00'];
snap('locator to position', locs.map(s => L.locToLatLon(s)));
snap('non-text locators', [L.locToLatLon(undefined), L.locToLatLon(null), L.locToLatLon(5), L.locToLatLon(['IO91']), L.locToLatLon({})]);
const pts = [[51.5, -0.12], [0, 0], [-0.0001, -0.0001], [90, 180], [-90, -180], [89.999, 179.999], [-89.999, -179.999], [51.5, -0.7], [52.0, 1.0], [52.5, 2.0], [-33.86, 151.21], [35.68, 139.69], [40.7128, -74.006], [10, 20], [10.5, 20.5], [0.04, 0.08], [0.0416, 0.0833], [0.041, 0.083], [45, 90], [-45, -90], [1, 2], [89.5, 0], [0, 179.5], [51.4999, -0.1], [51.50001, -0.12001]];
snap('position to locator', pts.map(([a, b]) => L.latLonToLoc(a, b)));
snap('round trip', pts.map(([a, b]) => { const loc = L.latLonToLoc(a, b), p = L.locToLatLon(loc); return [loc, p && [p.lat, p.lon]]; }));
const texts = ['51.5, -0.12', '51.5,-0.12', '51.5 -0.12', '51.5   -0.12', '51.5 , -0.12', '-33.86, 151.21', '0, 0', '90, 180', '-90, -180', '90.0001, 0', '0, 180.0001', '-90.0001, 0', '0, -180.0001', '51, -1', '51.', '.5, .5', '51.5', '51.5, -0.12, 3', 'IO91wm', 'io91', 'JN58', ' 51.5, -0.12 ', '+51.5, 0', '51.5; 0', '51.5,', ',0', 'a, b', '', '0 0', '12 34', '1e1, 2', '89.99999, 179.99999', '-0, -0'];
snap('parse location', texts.map(s => L.parseLocation(s)));
snap('parse non-text', [L.parseLocation(undefined), L.parseLocation(null), L.parseLocation(51), L.parseLocation(['51.5', '-0.12']), L.parseLocation({})]);
if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All locator snapshot tests passed');
