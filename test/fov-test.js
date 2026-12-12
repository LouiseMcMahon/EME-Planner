// FOV calibration test against a simulated textured world. Run: node test/fov-test.js
const O = require('../js/orient.js'), F = require('../js/fovcal.js');
let fail = 0;
const near = (name, got, want, tol) => { const ok = Math.abs(got - want) <= tol; if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + ': got ' + got.toFixed(2) + ', want ' + want + ' +/-' + tol); };

// A textured "scene": smooth pseudo-random brightness as a function of direction
// (value noise: non-repeating, like foliage and rooflines; periodic test patterns would fool any matcher)
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (hash(i, j) * (1 - sx) + hash(i + 1, j) * sx) * (1 - sy) + (hash(i, j + 1) * (1 - sx) + hash(i + 1, j + 1) * sx) * sy; };
const tex = (az, el) => 255 * (0.6 * vnoise(az / 3.1, el / 3.1) + 0.3 * vnoise(az / 1.3 + 50, el / 1.3) + 0.1 * vnoise(az / 0.6 + 90, el / 0.6));
const W = 270, H = 480;
function frame(basis, trueFov) {
  const fpx = (Math.max(W, H) / 2) / Math.tan(trueFov / 2 * Math.PI / 180), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = O.pixelRay(basis, x + 0.5, y + 0.5, W / 2, H / 2, fpx), v = tex(r.az, r.el), i = (y * W + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  return d;
}
for (const trueFov of [69, 60, 82]) {
  const cal = new F.FovCalibrator();
  // pan right then back left, 1 deg per frame, pitched up 10 deg, with +/-0.3 deg sensor noise
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  const poses = []; for (let a = 0; a >= -40; a -= 1) poses.push(a); for (let a = -40; a <= 0; a += 1) poses.push(a);
  for (const alpha of poses) {
    const basis = O.cameraBasis(alpha + 0.3 * rnd(), 100 + 0.3 * rnd(), 0, 0);
    cal.feed({ data: frame(basis, trueFov), W, H, basis });
  }
  const e = cal.estimate(Math.max(W, H));
  console.log('true ' + trueFov + ': pairs ' + e.n + ', span ' + e.spanDeg.toFixed(0) + ' deg, spread +/-' + e.spreadDeg.toFixed(2));
  near('estimated FOV for true ' + trueFov, e.fovDeg, trueFov, 1.5);
}
// a static scene (no real image motion despite sensor motion) must not be accepted as a measurement
{
  const cal = new F.FovCalibrator(), still = frame(O.cameraBasis(0, 100, 0, 0), 69);
  for (let a = 0; a > -30; a -= 1) cal.feed({ data: still, W, H, basis: O.cameraBasis(a, 100, 0, 0) });
  const e = cal.estimate(Math.max(W, H)); console.log((!e || e.n < 3 ? 'PASS' : 'FAIL') + ' frozen image gives no estimate'); if (e && e.n >= 3) fail++;
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All FOV tests passed');
