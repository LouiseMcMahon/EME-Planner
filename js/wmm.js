/* World Magnetic Model WMM2025 (NOAA NCEI / British Geological Survey), valid 2025.0 to 2030.0. The coefficient table below is copied
 * unchanged from NOAA's WMM2025COF.zip (https://www.ncei.noaa.gov/sites/default/files/2024-12/WMM2025COF.zip): rows n,m,g,h,gdot,hdot.
 * The evaluation code is ours; test/faraday-test.js checks it against NOAA's published test values (WMM2025_TEST_VALUES.txt). */
(function (root) {
  'use strict';
  const EPOCH = 2025.0, VALID_TO = 2030.0, A = 6378.137, F = 1 / 298.257223563, RE = 6371.2;
  const COF = '1,0,-29351.8,0.0,12.0,0.0;1,1,-1410.8,4545.4,9.7,-21.5;2,0,-2556.6,0.0,-11.6,0.0;2,1,2951.1,-3133.6,-5.2,-27.7;2,2,1649.3,-815.1,-8.0,-12.1;3,0,1361.0,0.0,-1.3,0.0;3,1,-2404.1,-56.6,-4.2,4.0;3,2,1243.8,237.5,0.4,-0.3;3,3,453.6,-549.5,-15.6,-4.1;4,0,895.0,0.0,-1.6,0.0;4,1,799.5,278.6,-2.4,-1.1;4,2,55.7,-133.9,-6.0,4.1;4,3,-281.1,212.0,5.6,1.6;4,4,12.1,-375.6,-7.0,-4.4;5,0,-233.2,0.0,0.6,0.0;5,1,368.9,45.4,1.4,-0.5;5,2,187.2,220.2,0.0,2.2;5,3,-138.7,-122.9,0.6,0.4;5,4,-142.0,43.0,2.2,1.7;5,5,20.9,106.1,0.9,1.9;6,0,64.4,0.0,-0.2,0.0;6,1,63.8,-18.4,-0.4,0.3;6,2,76.9,16.8,0.9,-1.6;6,3,-115.7,48.8,1.2,-0.4;6,4,-40.9,-59.8,-0.9,0.9;6,5,14.9,10.9,0.3,0.7;6,6,-60.7,72.7,0.9,0.9;7,0,79.5,0.0,-0.0,0.0;7,1,-77.0,-48.9,-0.1,0.6;7,2,-8.8,-14.4,-0.1,0.5;7,3,59.3,-1.0,0.5,-0.8;7,4,15.8,23.4,-0.1,0.0;7,5,2.5,-7.4,-0.8,-1.0;7,6,-11.1,-25.1,-0.8,0.6;7,7,14.2,-2.3,0.8,-0.2;8,0,23.2,0.0,-0.1,0.0;8,1,10.8,7.1,0.2,-0.2;8,2,-17.5,-12.6,0.0,0.5;8,3,2.0,11.4,0.5,-0.4;8,4,-21.7,-9.7,-0.1,0.4;8,5,16.9,12.7,0.3,-0.5;8,6,15.0,0.7,0.2,-0.6;8,7,-16.8,-5.2,-0.0,0.3;8,8,0.9,3.9,0.2,0.2;9,0,4.6,0.0,-0.0,0.0;9,1,7.8,-24.8,-0.1,-0.3;9,2,3.0,12.2,0.1,0.3;9,3,-0.2,8.3,0.3,-0.3;9,4,-2.5,-3.3,-0.3,0.3;9,5,-13.1,-5.2,0.0,0.2;9,6,2.4,7.2,0.3,-0.1;9,7,8.6,-0.6,-0.1,-0.2;9,8,-8.7,0.8,0.1,0.4;9,9,-12.9,10.0,-0.1,0.1;10,0,-1.3,0.0,0.1,0.0;10,1,-6.4,3.3,0.0,0.0;10,2,0.2,0.0,0.1,-0.0;10,3,2.0,2.4,0.1,-0.2;10,4,-1.0,5.3,-0.0,0.1;10,5,-0.6,-9.1,-0.3,-0.1;10,6,-0.9,0.4,0.0,0.1;10,7,1.5,-4.2,-0.1,0.0;10,8,0.9,-3.8,-0.1,-0.1;10,9,-2.7,0.9,-0.0,0.2;10,10,-3.9,-9.1,-0.0,-0.0;11,0,2.9,0.0,0.0,0.0;11,1,-1.5,0.0,-0.0,-0.0;11,2,-2.5,2.9,0.0,0.1;11,3,2.4,-0.6,0.0,-0.0;11,4,-0.6,0.2,0.0,0.1;11,5,-0.1,0.5,-0.1,-0.0;11,6,-0.6,-0.3,0.0,-0.0;11,7,-0.1,-1.2,-0.0,0.1;11,8,1.1,-1.7,-0.1,-0.0;11,9,-1.0,-2.9,-0.1,0.0;11,10,-0.2,-1.8,-0.1,0.0;11,11,2.6,-2.3,-0.1,0.0;12,0,-2.0,0.0,0.0,0.0;12,1,-0.2,-1.3,0.0,-0.0;12,2,0.3,0.7,-0.0,0.0;12,3,1.2,1.0,-0.0,-0.1;12,4,-1.3,-1.4,-0.0,0.1;12,5,0.6,-0.0,-0.0,-0.0;12,6,0.6,0.6,0.1,-0.0;12,7,0.5,-0.1,-0.0,-0.0;12,8,-0.1,0.8,0.0,0.0;12,9,-0.4,0.1,0.0,-0.0;12,10,-0.2,-1.0,-0.1,-0.0;12,11,-1.3,0.1,-0.0,0.0;12,12,-0.7,0.2,-0.1,-0.1';
  // Stryker disable next-line ArrayDeclaration: equivalent, an extra leading element only shifts every row index together and row 0 is never read
  const rows = COF.split(';').map(r => r.split(',').map(Number)), N = 12, g = [], h = [], gd = [], hd = [];
  // Stryker disable next-line ArrayDeclaration,ArithmeticOperator: equivalent, JavaScript arrays grow when assigned past their end, so a short or empty row behaves the same
  for (let n = 0; n <= N; n++) { g.push(new Array(N + 1).fill(0)); h.push(new Array(N + 1).fill(0)); gd.push(new Array(N + 1).fill(0)); hd.push(new Array(N + 1).fill(0)); }
  for (const [n, m, a, b, c, d] of rows) { g[n][m] = a; h[n][m] = b; gd[n][m] = c; hd[n][m] = d; }
  const D2R = Math.PI / 180;
  // Schmidt semi-normalised associated Legendre functions P(n,m)(sin phi), n,m <= N
  function legendre(phi) {
    const s = Math.sin(phi), c = Math.cos(phi), P = [];
    // Stryker disable next-line ArrayDeclaration,ArithmeticOperator: equivalent, every entry used is assigned before it is read
    for (let n = 0; n <= N; n++) P.push(new Array(N + 1).fill(0));
    P[0][0] = 1;
    for (let n = 1; n <= N; n++) {
      for (let m = 0; m <= n; m++) {
        if (n === m) P[n][m] = (2 * n - 1) * c * P[n - 1][n - 1];
        else P[n][m] = ((2 * n - 1) * s * P[n - 1][m] - (n + m - 1) * (n - 2 >= m ? P[n - 2][m] : 0)) / (n - m);
      }
    }
    for (let n = 1; n <= N; n++) for (let m = 1; m <= n; m++) { let f = 1; for (let j = n - m + 1; j <= n + m; j++) f /= j; P[n][m] *= Math.sqrt(2 * f); }   // sqrt(2 (n-m)! / (n+m)!)
    return P;
  }
  // rotate (north, down) from the geocentric to the geodetic frame by psi (a rotation, so it keeps the length of the vector)
  const rotate = (Bn, Z, psi) => ({ X: Bn * Math.cos(psi) - Z * Math.sin(psi), Zg: Bn * Math.sin(psi) + Z * Math.cos(psi) });
  // Field at geodetic latitude/longitude (degrees), height above the WGS-84 ellipsoid (km), decimal year. Returns nT in the geodetic frame: x north, y east, z down.
  function field(latDeg, lonDeg, hKm, year) {
    const phi = latDeg * D2R, lam = lonDeg * D2R, e2 = F * (2 - F), sp = Math.sin(phi), cp = Math.cos(phi), Nn = A / Math.sqrt(1 - e2 * sp * sp);
    const p = (Nn + hKm) * cp, z = (Nn * (1 - e2) + hKm) * sp, r = Math.hypot(p, z), phiC = Math.asin(z / r), dt = year - EPOCH;
    const eps = 1e-6, P = legendre(phiC), Pp = legendre(phiC + eps), Pm = legendre(phiC - eps);
    let Br = 0, Bn = 0, Be = 0;
    for (let n = 1; n <= N; n++) {
      const f = Math.pow(RE / r, n + 2);
      for (let m = 0; m <= n; m++) {
        const gg = g[n][m] + dt * gd[n][m], hh = h[n][m] + dt * hd[n][m], cm = Math.cos(m * lam), sm = Math.sin(m * lam), t = gg * cm + hh * sm;
        Br += (n + 1) * f * t * P[n][m];
        Bn -= f * t * (Pp[n][m] - Pm[n][m]) / (2 * eps);
        Be += f * m * (gg * sm - hh * cm) * P[n][m] / Math.cos(phiC);
      }
    }
    const Z = -Br, psi = phiC - phi, { X, Zg } = rotate(Bn, Z, psi);
    const H = Math.hypot(X, Be), Ft = Math.hypot(H, Zg);
    return { x: X, y: Be, z: Zg, h: H, f: Ft, incl: Math.atan2(Zg, H) / D2R, decl: Math.atan2(Be, X) / D2R };
  }
  const decimalYear = ms => { const d = new Date(ms), y = d.getUTCFullYear(), a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1); return y + (ms - a) / (b - a); };
  const api = { rotate, field, decimalYear, EPOCH, VALID_TO };
  // Stryker disable next-line all: UMD export boilerplate; the browser branch runs in the end-to-end tests
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WMM = api;
})(globalThis);   // globalThis is window in a browser
