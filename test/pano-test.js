// Panorama builder: render frames of a known synthetic sky/obstruction field through the same geometry the scanner uses,
// stitch them, and check that the panorama matches the field at the right directions.
const O = require('../js/orient.js'), { Pano } = require('../js/pano.js');
let fails = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };

// world colour as a function of true azimuth/elevation: smooth, unique per direction
const field = (az, el) => [128 + 100 * Math.sin(az * Math.PI / 180), 128 + 100 * Math.cos(az * Math.PI / 180 * 2), 60 + 3 * (el + 10)];
const W = 360, H = 202, fov = 69, fpx = (W / 2) / Math.tan(fov / 2 * Math.PI / 180);
function render(alpha, beta, gamma, offset) {
  const basis = O.cameraBasis(alpha, beta, gamma, 0), data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = O.pixelRay(basis, x + 0.5, y + 0.5, W / 2, H / 2, fpx), c = field(O.norm360(r.az + offset), r.el), o = (y * W + x) * 4;
    data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
  }
  return { data, W, H, fpx, basis, offset };
}
function run(offset) {
  const P = new Pano(4, -10, 70);
  // sweep the whole circle, three tilts (pitch beta 90 = horizon, above 90 = tilted up)
  for (const beta of [90, 110, 130]) for (let a = 0; a < 360; a += 25) P.addFrame(render(a, beta, 0, offset));
  let n = 0, bad = 0, worst = 0;
  for (let k = 0; k < 4000; k++) {
    const az = (k * 137.508) % 360, el = -5 + ((k * 61) % 700) / 10, i = Math.floor(az * 4), j = Math.floor((70 - el) * 4);
    if (P.best[j * P.W + i] === Infinity) continue;
    const exp = field((i + 0.5) / 4, 70 - (j + 0.5) / 4), q = (j * P.W + i) * 4;
    const err = Math.max(Math.abs(P.rgba[q] - exp[0]), Math.abs(P.rgba[q + 1] - exp[1]), Math.abs(P.rgba[q + 2] - exp[2]));
    n++; worst = Math.max(worst, err); if (err > 14) bad++;
  }
  return { P, n, bad, worst };
}
{
  const r0 = run(0);
  check('stitched pixels match the true field (no offset)', r0.n > 2000 && r0.bad / r0.n < 0.02, r0.n + ' sampled, ' + r0.bad + ' off by >14, worst ' + r0.worst.toFixed(0));
  check('covers the band 0..40 deg', r0.P.coverage(0, 40) > 0.97, (r0.P.coverage(0, 40) * 100).toFixed(1) + '%');
  const r1 = run(33);
  check('heading offset is honoured', r1.n > 2000 && r1.bad / r1.n < 0.02, r1.bad + ' bad of ' + r1.n);
  // the 0/360 seam: columns either side of north must be continuous
  const P = r0.P; let seam = 0; for (const j of [200, 240, 280]) { const a = (j * P.W) * 4, b = (j * P.W + P.W - 1) * 4; seam = Math.max(seam, Math.abs(P.rgba[a] - P.rgba[b]), Math.abs(P.rgba[a + 1] - P.rgba[b + 1])); }
  check('no visible seam at north', seam < 12, 'max step ' + seam.toFixed(0));
  check('size is small', P.W === 1440 && P.H === 320 && P.rgba.length === 1440 * 320 * 4);
  const one = new Pano(4, -10, 70); one.addFrame(render(90, 90, 0, 0));
  check('one frame leaves most of the circle empty', one.coverage(0, 40) < 0.3 && one.coverage(0, 40) > 0.05, (one.coverage(0, 40) * 100).toFixed(0) + '%');
  const t0 = Date.now(); for (let k = 0; k < 30; k++) one.addFrame(render(k * 10, 90, 0, 0)); 
  const t = process.hrtime.bigint(); const fr = render(10, 90, 0, 0); const s = process.hrtime.bigint(); one.addFrame(fr); const ms = Number(process.hrtime.bigint() - s) / 1e6;
  check('adding a frame is cheap', ms < 40, ms.toFixed(1) + ' ms in node');
}
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All panorama tests passed');
