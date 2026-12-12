// Simulated-world test of the live scan maths. Run: node test/scan-test.js
const O = require('../js/orient.js');
const { SkylineScanner } = require('../js/scanner.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const near = (name, got, want, tol) => check(name, Math.abs(got - want) <= tol, 'got ' + got.toFixed(3) + ', want ' + want + ' +/-' + tol);

// ---- basis sanity ----
let b = O.cameraBasis(0, 90, 0, 0);          // phone upright, facing north
let ae = O.azEl(b.f); near('upright faces north az', ae.az > 180 ? ae.az - 360 : ae.az, 0, 1e-6); near('upright pitch', ae.el, 0, 1e-6);
ae = O.azEl(b.r); near('image-right is east', ae.az, 90, 1e-6);
ae = O.azEl(b.u); near('image-up is up', ae.el, 90, 1e-6);
b = O.cameraBasis(90, 90, 0, 0);             // alpha 90 => turned anticlockwise => faces west
near('alpha 90 faces west', O.azEl(b.f).az, 270, 1e-6);
b = O.cameraBasis(0, 100, 0, 0); near('beta 100 pitches up 10 deg', O.azEl(b.f).el, 10, 1e-6);
// right-handedness / orthonormal for assorted poses incl. landscape
const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
let worst = 0;
for (const [a, bb, g, s] of [[10, 80, 5, 0], [200, 95, -4, 90], [300, 110, 3, 270], [45, 70, -10, 180]]) {
  const B = O.cameraBasis(a, bb, g, s), rxu = cross(B.r, B.u);
  worst = Math.max(worst, Math.hypot(rxu[0] + B.f[0], rxu[1] + B.f[1], rxu[2] + B.f[2]));
}
near('r x u = -f for all poses', worst, 0, 1e-9);
// landscape: device top pointing left, camera north => image-right should be east
{ // construct pose: portrait upright north (alpha 0,beta 90,gamma 0) then roll device 90 deg CCW about the camera axis
  // For screenAngle 90, device +X (screen right in portrait) points up, so image right = device -Y
  const B = O.cameraBasis(0, 90, 0, 90); // r = R*(0,-1,0) ; with R upright => device -Y => world down => not meaningful alone
  check('landscape basis orthonormal', Math.abs(Math.hypot(...B.r) - 1) < 1e-9);
}

// ---- simulated world ----
const truth = az => { az = ((az % 360) + 360) % 360; if (az >= 144 && az < 180) return 14.4; if (az >= 270 && az < 306) return 32.4; if (az >= 20 && az < 30) return 5; return 0; };
const FOV = 69, W = 270, H = 480, fpx = (Math.max(W, H) / 2) / Math.tan(FOV / 2 * Math.PI / 180);
const OFFSET = 37; // sensor frame is rotated 37 deg from true north (iOS arbitrary alpha reference)
function render(basis, trueOff) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = O.pixelRay(basis, x + 0.5, y + 0.5, W / 2, H / 2, fpx);
    const sky = r.el > truth(r.az + trueOff);        // az in sensor frame + offset = true azimuth
    const i = (y * W + x) * 4, v = sky ? 225 : 35;
    d[i] = v; d[i + 1] = v; d[i + 2] = v + (sky ? 8 : 0); d[i + 3] = 255;
  }
  return d;
}
const sc = new SkylineScanner(5);
for (let alpha = 0; alpha < 360; alpha += 8) {
  const basis = O.cameraBasis(alpha, 90 + 15, 0, 0);   // pitched up 15 deg so skylines are in frame
  const data = render(basis, OFFSET);
  const ys = sc.analyze(data, W, H, 120);
  sc.addFrame({ ys, W, H, fpx, basis, offset: OFFSET });
  sc.addFrame({ ys, W, H, fpx, basis, offset: OFFSET });
  sc.addFrame({ ys, W, H, fpx, basis, offset: OFFSET });
  sc.addFrame({ ys, W, H, fpx, basis, offset: OFFSET });
}
let worstErr = 0, missing = 0;
for (let i = 0; i < sc.n; i++) {
  let tmax = 0; for (let a = i * 5; a < i * 5 + 5; a += 0.25) tmax = Math.max(tmax, truth(a));
  const v = sc.value(i);
  if (v.el === null) { missing++; continue; }
  worstErr = Math.max(worstErr, Math.abs(v.el - tmax));
}
check('every bin observed', missing === 0, missing + ' missing');
near('worst bin error (deg) vs truth', worstErr, 0, 1.6);
console.log('coverage', JSON.stringify(sc.coverage()));

// ---- wrong offset is detectable: features shift by exactly the offset error ----
const sc2 = new SkylineScanner(5);
for (let alpha = 0; alpha < 360; alpha += 8) {
  const basis = O.cameraBasis(alpha, 105, 0, 0), ys = sc2.analyze(render(basis, OFFSET), W, H, 120);
  for (let k = 0; k < 4; k++) sc2.addFrame({ ys, W, H, fpx, basis, offset: OFFSET + 10 });
}
check('10 deg offset error moves the obstruction', sc2.value(Math.floor((144 + 10) / 5) + 1).el > 10 && sc2.value(Math.floor((144) / 5)).el < 5);

// ---- tilt-up detection: pitch 0 cannot see a 32 deg obstruction top inside a 69 deg tall frame? it can; use frame shifted down ----
const sc3 = new SkylineScanner(5);
for (let alpha = 90; alpha < 150; alpha += 8) {   // alpha 90..150 => sensor heading 270..210 => true az ~307..247
  const basis = O.cameraBasis(alpha, 90 - 20, 0, 0), ys = sc3.analyze(render(basis, OFFSET), W, H, 120); // looking down 20 deg: top edge at ~14 deg
  for (let k = 0; k < 4; k++) sc3.addFrame({ ys, W, H, fpx, basis, offset: OFFSET });
}
check('tilted too low => flagged "up"', sc3.value(Math.floor(285 / 5)).status === 'up', sc3.value(Math.floor(285 / 5)).status);

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All scan tests passed');
