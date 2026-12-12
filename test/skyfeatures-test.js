// Sky feature labels: positions come out right (cross-checked against catalogue galactic coordinates), and the map agrees with what we say about it.
const A = require('../js/astro.js'), M = require('../js/model.js'), F = require('../js/skyfeatures.js'), SM = require('../js/skymap-data.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const gal = f => f.l !== undefined ? { l: f.l, b: f.b } : A.eqToGal(f.ra, f.dec), by = id => F.list.find(f => f.id === id);
const T = (l, b) => SM.data[Math.floor(b + 90) * 360 + (Math.floor(l) % 360 + 360) % 360] * SM.scale;
const local = (l, b) => { let s = 0, w = 0; for (let db = -3; db <= 3; db++) for (let dl = -3; dl <= 3; dl++) { if (Math.abs(db) < 2 && Math.abs(dl) < 2) continue; const c = Math.cos((b + db) * Math.PI / 180); s += T(l + dl, b + db) * c; w += c; } return s / w; };
// our equatorial->galactic conversion against the galactic coordinates stated by the Wikipedia page for Cas A (111.734745, -2.129570)
{ const g = gal(by('casa')); check('Cas A converts to the stated galactic coordinates (within 0.05 deg)', Math.abs(g.l - 111.7347) < 0.05 && Math.abs(g.b + 2.1296) < 0.05, g.l.toFixed(3) + ', ' + g.b.toFixed(3)); }
{ const g = gal(by('crab')); check('Crab is at G184.6-5.8 (Cambridge SNR catalogue)', Math.abs(g.l - 184.6) < 0.1 && Math.abs(g.b + 5.8) < 0.1, g.l.toFixed(2) + ', ' + g.b.toFixed(2)); }
{ const g = gal(by('cyga')); check('Cyg A near the MPIfR slide value l=76.48, b=5.55 (within 0.4 deg)', Math.abs(g.l - 76.48) < 0.4 && Math.abs(g.b - 5.55) < 0.4, g.l.toFixed(2) + ', ' + g.b.toFixed(2)); }
{ const g = gal(by('sgra')); check('Sgr A is at the galactic centre', Math.abs(((g.l + 180) % 360) - 180) < 0.1 && Math.abs(g.b) < 0.1, g.l.toFixed(2) + ', ' + g.b.toFixed(2)); }
// what we claim about the map
for (const f of F.list.filter(f => f.kind === 'hot' && f.inMap)) { const g = gal(f), t = T(g.l, g.b), loc = local(g.l, g.b); check(f.short + ' is a hot spot in the map (cell well above its surroundings)', t > (f.id === 'nps' ? 1.1 : 1.5) * loc, t.toFixed(0) + ' vs surroundings ' + loc.toFixed(0) + ' K'); }
for (const f of F.list.filter(f => f.kind === 'hot' && !f.inMap)) { const g = gal(f), t = T(g.l, g.b), loc = local(g.l, g.b); check(f.short + ' is absent from the map (cell is just the background)', t < 1.3 * loc, t.toFixed(0) + ' vs surroundings ' + loc.toFixed(0) + ' K'); }
const cold = M.coldSpots(3, 25);
check('three separated cold patches found', cold.length === 3 && cold.every((a, i) => cold.every((b, j) => i === j || Math.hypot(a.l - b.l, a.b - b.b) > 5)));
check('cold patches are cold and away from the plane', cold.every(c => c.t < 16 && Math.abs(c.b) > 20), cold.map(c => 'l' + c.l.toFixed(0) + ' b' + c.b.toFixed(0) + ' ' + c.t.toFixed(1) + 'K').join(' | '));
check('every feature has a name, short name and note', F.list.every(f => f.name && f.short && f.note));
// horizon conversion: a feature on the meridian at its declination-matching latitude is overhead
{ const f = by('casa'), lst = f.ra, h = A.eqToHoriz(f.ra, f.dec, f.dec, lst); check('feature at the zenith when on the meridian at latitude = dec', h.el > 89.9, h.el.toFixed(2)); }
// Loop circles (Planck 2015 XXV values) and an independent consistency check: the North Polar Spur ridge position, which comes from a different paper (Dickinson 2018), should lie on the Loop I circle
{ const SF = require('../js/skyfeatures.js'), D = Math.PI / 180, lp = SF.loops.find(x => x.id === 'loop1'), nps = SF.list.find(x => x.id === 'nps');
  const sep = Math.acos(Math.sin(lp.b * D) * Math.sin(nps.b * D) + Math.cos(lp.b * D) * Math.cos(nps.b * D) * Math.cos((lp.l - nps.l) * D)) / D;
  // Berkhuijsen, Haslam & Salter 1971 Table 1 (read in the scan): centre l, b and diameter
  const BHS = { loop1: [329, 17.5, 116], loop2: [100, -32.5, 91], loop3: [124, 15.5, 65], loop4: [315, 48.5, 39.5] };
  check('four loops, each matching Berkhuijsen et al. 1971 Table 1 (radius = half the diameter)', SF.loops.length === 4 && SF.loops.every(x => BHS[x.id] && x.l === BHS[x.id][0] && x.b === BHS[x.id][1] && x.radius === BHS[x.id][2] / 2));
  check('the North Polar Spur ridge point lies on the Loop I circle (within 3 degrees)', Math.abs(sep - lp.radius) < 3, 'separation from centre ' + sep.toFixed(1) + ' deg, radius ' + lp.radius); }
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All sky feature tests passed');
