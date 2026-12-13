// The scanner page's compass, motion, field-of-view and save rules: js/scanlogic.js. Run: node test/scanlogic-test.js
const SL = require('../js/scanlogic.js'), O = require('../js/orient.js'), A = require('../js/astro.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

// ---- compass ----
const s0 = { manualOffset: null, absolute: false, autoOffset: null };
check('base offset: nothing known is 0 and not calibrated', SL.baseOffset(s0) === 0 && !SL.calibrated(s0));
check('base offset: manual wins over everything', SL.baseOffset({ manualOffset: 12, absolute: true, autoOffset: 99 }) === 12 && SL.calibrated({ manualOffset: 0, absolute: false, autoOffset: null }));
check('base offset: absolute compass needs none', SL.baseOffset({ manualOffset: null, absolute: true, autoOffset: 99 }) === 0 && SL.calibrated({ manualOffset: null, absolute: true, autoOffset: null }));
check('base offset: iOS auto offset', SL.baseOffset({ manualOffset: null, absolute: false, autoOffset: 33 }) === 33 && SL.calibrated({ manualOffset: null, absolute: false, autoOffset: 0 }));
check('manual offset moves the crosshair reading onto the true bearing', near(SL.manualOffsetFor({ manualOffset: 10, absolute: false, autoOffset: null }, 100, { az: 95 }), 15) && near(SL.manualOffsetFor(s0, 5, { az: 355 }), 10));
check('manual offset wraps into 0-360', near(SL.manualOffsetFor(s0, 10, { az: 20 }), 350));
const upright = { alpha: 0, beta: 90, gamma: 0 };   // upright in portrait, looking at the horizon
const ae = O.azEl(O.cameraBasis(0, 90, 0, 0).f);
check('learned offset starts from the first reading', near(SL.learnOffset(null, 100, upright), O.norm360(100 - ae.az)));
const cand = O.norm360(100 - ae.az);
check('learned offset is smoothed 10% towards the new reading', near(SL.learnOffset(cand - 20, 100, upright), O.norm360(cand - 20 + 2)) && near(SL.learnOffset(cand + 20, 100, upright), O.norm360(cand + 20 - 2)));
check('learned offset takes the short way round north', near(SL.learnOffset(359, 100, { alpha: 0, beta: 90, gamma: 0 }) , O.norm360(359 + 0.1 * (((cand - 359 + 540) % 360) - 180))));
check('learned offset ignores readings with the phone tilted up or down', SL.learnOffset(7, 100, { alpha: 0, beta: 0, gamma: 0 }) === 7 && SL.learnOffset(null, 100, { alpha: 0, beta: 0, gamma: 0 }) === null);
check('calibration text with and without a true elevation', SL.calibrationText(123.4, 'Sun', { el: 10.04 }, 12.26) === 'Compass set so the crosshair reads 123° (Sun). Sensor elevation read 10.0° vs true 12.3°.' && SL.calibrationText(5, 'landmark', { el: 1 }, undefined) === 'Compass set so the crosshair reads 5° (landmark).' && SL.calibrationText(5, 'x', { el: 1 }, null).endsWith('(x).'));
check('mark text', SL.markText({ az: 200.4, el: 12.34 }) === 'Marked: obstruction at 200° is 12.3° high (±5°).');
const t0 = Date.UTC(2026, 11, 12, 12);
check('sun or moon: needs a location', SL.bodyAt(A, 'sun', null, 0, t0).error.startsWith('Set your location first') && SL.bodyAt(A, 'moon', undefined, 0, t0).error.startsWith('Set your location first'));
const sun = SL.bodyAt(A, 'sun', 52, -1, t0), jd = A.julian(t0), want = A.topo(A.sunVec(jd), A.gmstDeg(jd), 52, -1);
check('sun position comes from the astronomy module', !sun.error && near(sun.r.az, want.az) && near(sun.r.el, want.el) && sun.r.el > 0);
const moon = SL.bodyAt(A, 'moon', 52, -1, t0), wantM = A.topo(A.moonVec(jd), A.gmstDeg(jd), 52, -1);
check('moon position likewise (or below the horizon)', moon.error ? moon.error === 'The moon is below the horizon at your location right now.' && wantM.el < 0 : near(moon.r.az, wantM.az));
check('below the horizon says so for the sun at midnight', SL.bodyAt(A, 'sun', 52, -1, Date.UTC(2026, 11, 12, 0)).error === 'The sun is below the horizon at your location right now.');
check('latitude 0 is a location', !SL.bodyAt(A, 'sun', 0, 0, t0).error || SL.bodyAt(A, 'sun', 0, 0, t0).error.startsWith('The sun'));

// ---- motion ----
const b1 = O.cameraBasis(0, 90, 0, 0), b2 = O.cameraBasis(10, 90, 0, 0);
check('no previous pose keeps the speed', SL.turnSpeed(null, b1, 1000, 7) === 7);
const sp = SL.turnSpeed({ b: b1, t: 0 }, b2, 1000, 7);
check('speed is degrees turned per second', near(sp, O.angleBetween(b1.f, b2.f) / 1) && sp > 1 && near(SL.turnSpeed({ b: b1, t: 0 }, b2, 500, 7), sp * 2));
check('no time passed keeps the speed', SL.turnSpeed({ b: b1, t: 5 }, b2, 5, 7) === 7);
check('roll alone counts as turning', SL.turnSpeed({ b: O.cameraBasis(0, 90, 0, 0), t: 0 }, O.cameraBasis(0, 90, 20, 0), 1000, 0) > 1);
check('the panorama only grows once the view moved 2.5 degrees', SL.viewMoved(b2, null) && !SL.viewMoved(b1, b1) && SL.viewMoved(b2, b1) && !SL.viewMoved(O.cameraBasis(1, 90, 0, 0), b1) && SL.viewMoved(O.cameraBasis(0, 90, 4, 0), b1));

// ---- field of view ----
check('fov text while collecting and while estimating', SL.fovText(null).endsWith('collecting…') && SL.fovText({ n: 5, spanDeg: 33.3, fovDeg: 68.04, spreadDeg: 1.26 }).endsWith('5 samples, 33° panned, now 68.0° ±1.3'));
const good = { n: 12, spanDeg: 60, spreadDeg: 2.4, fovDeg: 70 };
check('measurement finishes only when enough samples, span and agreement', SL.fovDone(good) && !SL.fovDone(null) && !SL.fovDone({ ...good, n: 11 }) && !SL.fovDone({ ...good, spanDeg: 59 }) && !SL.fovDone({ ...good, spreadDeg: 2.5 }));
check('good result is applied', SL.fovResult(good).ok && SL.fovResult(good).value === '70.0' && SL.fovResult(good).message === 'Camera field of view measured: 70.0° (±2.4, 12 samples over 60°). Applied and remembered on this phone. Re-measure if you change lens or zoom.');
check('implausible results are refused', !SL.fovResult({ ...good, fovDeg: 34.9 }).ok && !SL.fovResult({ ...good, fovDeg: 115.1 }).ok && SL.fovResult({ ...good, fovDeg: 35 }).ok && SL.fovResult({ ...good, fovDeg: 115 }).ok && SL.fovResult({ ...good, fovDeg: 20 }).message.startsWith('Measured 20.0°, which is implausible'));
check('stopping reports the last estimate', SL.fovStopped(null) === 'Stopped.' && SL.fovStopped(good) === 'Stopped. Latest estimate was 70.0° (not applied).');

// ---- saving ----
check('escaping', SL.esc('<a href="x">&</a>') === '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
check('new site id from time and random', SL.newSiteId(1000, 0.5) === 'rs' + (0.5).toString(36).slice(2, 5) && SL.newSiteId(35, 0.123456).startsWith('z'));
check('target label', SL.targetLabel(null).includes('Update my working profile') && SL.targetLabel({ name: 'My <b>Garden' }).includes('Update site: My bGarden') && SL.targetLabel(null).endsWith('A new site (a different place)…</option>'));
check('gps fallback text', SL.gpsFallbackText({ lat: 52.123456, lon: -1.5 }) === 'Could not get a GPS fix. Use the planner\'s saved location (52.1235, -1.5000) for this new site?');
const hz = { bin: 10, el: new Array(36).fill(0), ty: new Array(36).fill(0), tq: new Array(36).fill(-1) };
hz.el[0] = 10; hz.el[1] = 20; hz.el[2] = 30; hz.ty[1] = 1; hz.ty[2] = 2; hz.tq[1] = 50; hz.tq[2] = 101; hz.tq[3] = 20;
check('degrees by type', SL.degOfType(hz, 0) === 10 && SL.degOfType(hz, 1) === 10 && SL.degOfType(hz, 2) === 10 && SL.degOfType({ bin: 5, el: [1, 0, 1] }, 0) === 10);
const m = { horizon: hz, sites: [{ id: 'a', name: 'G<>' }], activeSite: 'a' };
const L1 = SL.savedLines({ m, newSite: { name: 'G' }, photo: { kb: 120 }, wantPhoto: true, synced: true });
check('saved lines: site, obstructions, suggester, picture, sync', L1.length === 5 && L1[0] === 'Updated <b>G&lt;&gt;</b> (new site) with this scan.' &&
  L1[1] === 'Obstructions: 10° solid, 10° deciduous, 10° evergreen; highest 30°.' && L1[2] === '10° were typed by the suggester; review them on the obstructions page.' &&
  L1[3] === 'Panorama picture uploaded (120 KB).' && L1[4].startsWith('Synced to your server'), JSON.stringify(L1));
const L2 = SL.savedLines({ m: { horizon: { bin: 10, el: [0, 0], ty: null, tq: null } }, newSite: null, photo: null, wantPhoto: true, synced: false });
check('saved lines: working profile, no suggestions, failures', L2[0] === 'Updated your working profile with this scan.' && L2.length === 4 && L2[2].includes('NOT uploaded') && L2[3].startsWith('<b>Not reached the server.</b>') && L2[1].endsWith('highest 0°.'));
check('saved lines: no picture wanted', SL.savedLines({ m: { horizon: { bin: 10, el: [0] } }, newSite: null, photo: null, wantPhoto: false, synced: true })[2] === 'No panorama picture saved.');
check('save verdict', JSON.stringify(SL.saveVerdict(true, true)) === '{"kind":"good","title":"✓ Saved"}' && SL.saveVerdict(true, false).kind === 'warn' && SL.saveVerdict(false, true).title === '⚠ Saved on this phone only' && SL.saveVerdict(true, false).title === '✓ Saved');
check('download json', JSON.parse(SL.downloadJson({ lat: 1, lon: 2, horizon: { bin: 5, el: [1], ty: [0] } })).lon === 2 && SL.downloadJson({ lat: 1, lon: 2, horizon: { bin: 5, el: [1], ty: [0] } }).includes('\n '));
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All scanner logic tests passed');
