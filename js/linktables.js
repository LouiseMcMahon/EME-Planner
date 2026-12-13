/* LinkTables: the ARRL Handbook 2010 ch.30 tables (path loss, noise temperatures, typical stations) and the constants of the path-loss equation. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const Atmos = (typeof require !== 'undefined') ? require('./atmos.js') : root.Atmos;
  const R = 1.738e6, D_MEAN = 3.844e8, ETA = 0.065, K = 1.38e-23;   // Handbook eq (2) inputs
  // Whole-disk lunar brightness temperature. Measured disk averages: 233 K at 178 MHz (Baldwin 1961) and 232.7 K at 1.4 GHz (Zhang et al. 2012,
  // RAA 12, 1297, read; it lists 225-250 K from four other L-band measurements). The Handbook (30.10.1) says "around 210 K" without a source.
  const T_MOON = 230;
  const MOON_R_KM = 1738;                                          // Moon radius used for its apparent size (Kiel/Koeppen page says 1738 km; the Handbook uses 1.738e6 m)
  // Table 30.7: average two-way EME path loss, isotropic antennas, dB
  const TABLE_LOSS = { 50: 242.9, 144: 252.1, 222: 255.8, 432: 261.6, 902: 268.0, 1296: 271.2, 2304: 276.2, 3456: 279.7, 5760: 284.1, 10368: 289.2, 24048: 293.5 };
  // Table 30.8: typical contributions to system noise temperature (K). cmb, atm, moon, gal, side, ta, tr, ts
  const NOISE = {
    50: { cmb: 3, atm: 0, moon: 0, gal: 2400, side: 1100, ta: 3500, tr: 50, ts: 3500 }, 144: { cmb: 3, atm: 0, moon: 0, gal: 160, side: 100, ta: 260, tr: 50, ts: 310 },
    222: { cmb: 3, atm: 0, moon: 0, gal: 50, side: 50, ta: 100, tr: 50, ts: 150 }, 432: { cmb: 3, atm: 0, moon: 0, gal: 9, side: 33, ta: 45, tr: 40, ts: 85 },
    902: { cmb: 3, atm: 0, moon: 1, gal: 1, side: 30, ta: 35, tr: 35, ts: 70 }, 1296: { cmb: 3, atm: 0, moon: 2, gal: 0, side: 30, ta: 35, tr: 35, ts: 70 },
    2304: { cmb: 3, atm: 0, moon: 4, gal: 0, side: 30, ta: 37, tr: 40, ts: 77 }, 3456: { cmb: 3, atm: 1, moon: 5, gal: 0, side: 30, ta: 40, tr: 50, ts: 90 },
    5760: { cmb: 3, atm: 3, moon: 13, gal: 0, side: 30, ta: 50, tr: 60, ts: 110 }, 10368: { cmb: 3, atm: 10, moon: 42, gal: 0, side: 30, ta: 85, tr: 75, ts: 160 },
    24048: { cmb: 3, atm: 70, moon: 170, gal: 0, side: 36, ta: 260, tr: 100, ts: 360 },
    // OURS, not in the Handbook (flag ours: true). 70 MHz: galactic from the 50 MHz row scaled by the sky spectral index (2.6), sidelobes interpolated
    // log-log between the 50 and 144 MHz rows, receiver as at 50 and 144. 47 and 77 GHz: atmosphere from ITU-R P.676 (js/atmos.js) at 30 deg elevation,
    // Moon filling a 2.4 m dish beam (T_MOON), sidelobes as the Handbook's 24 GHz row, receiver from an LNA noise figure of 3.5 dB at 47 GHz
    // (a commercial 47-50 GHz waveguide LNA listing, search result only) and 5 dB at 77 GHz (our guess). Totals are computed below.
    70: { cmb: 3, atm: 0, moon: 0, gal: 993, side: 509, tr: 50, ours: true },
    47088: { cmb: 3, atm: 'p676', moon: 230, gal: 0, side: 36, tr: 360, ours: true },
    77184: { cmb: 3, atm: 'p676', moon: 230, gal: 0, side: 36, tr: 627, ours: true },
  };
  // Stryker disable next-line ConditionalExpression: at 70 MHz the atmosphere noise rounds to the listed 0 K, so computing it for every row of ours gives the same table
  for (const [f, r] of Object.entries(NOISE)) if (r.ours) { if (r.atm === 'p676') r.atm = Math.round(Atmos.noiseK(+f, 30)); r.ta = r.cmb
    + r.atm + r.moon + r.gal + r.side; r.ts = r.ta + r.tr; }
  // Table 30.9: typical antenna and CW power for SNR 3 dB in 50 Hz. gain dBi, half-power beamwidth deg, power W
  const BASE = {
    50: { ant: '4 x 12 m Yagi', gain: 19.7, hpbw: 18.8, pw: 1200 }, 144: { ant: '4 x 6 m Yagi', gain: 21.0, hpbw: 15.4, pw: 500 },
      432: { ant: '4 x 6 m Yagi', gain: 25.0, hpbw: 10.5, pw: 250 },
    1296: { ant: '3 m dish', gain: 29.5, hpbw: 5.5, pw: 160 }, 2304: { ant: '3 m dish', gain: 34.5, hpbw: 3.1, pw: 60 }, 3456: { ant: '2 m dish', gain: 34.8, hpbw: 3.0, pw: 120 },
    5760: { ant: '2 m dish', gain: 39.2, hpbw: 1.8, pw: 60 }, 10368: { ant: '2 m dish', gain: 44.3, hpbw: 1.0, pw: 25 },
    // Not in Table 30.9. From W5LUA's 2021 EME talk for the North Texas Microwave Society (https://www.ntms.org/files/Mar2021/Collins_Radio_Club_W5LUA_EME.pdf):
    // 222: W5ZN's two 16-element K1FO Yagis and 500 W; 902: "3m Dish ... 150/300/600 watt" (we take 300 W); 24 GHz: "1.8m 2.4m offset fed dish and
    // 20 watts"; 47 GHz: "1.8 or 2.4 M offset fed dish ... and 30 watts minimum"; 77 GHz: RW3BP's 2.4 m dish and 100 W, whose echoes were copied
    // but no contact was completed (and US stations are limited to 316 mW EIRP there). Dish gain and beamwidth: eq (11) and 70 lambda/D (ours, as
    // checked against Table 30.9). 222 MHz gain: about 16 dBi per 16-element Yagi (modelled values of similar designs, search results only) plus 2.5 dB
    // for two (ours); beamwidth from gain using the Yagi rows of Table 30.9 (ours). 70 MHz: no published typical station found (src: 'none').
    222: { ant: '2 x 16-element Yagi', gain: 18.5, hpbw: 21.4, pw: 500, src: 'w5lua' },
    902: { ant: '3 m dish', dish: 3, pw: 300, src: 'w5lua' }, 24048: { ant: '2.4 m dish', dish: 2.4, pw: 20, src: 'w5lua' },
    47088: { ant: '2.4 m dish', dish: 2.4, pw: 30, src: 'w5lua' }, 77184: { ant: '2.4 m dish', dish: 2.4, pw: 100, src: 'w5lua' },
  };
  for (const [f, r] of Object.entries(BASE)) if (r.dish) { r.gain = Math.round(10 * (20 * Math.log10(r.dish / (299.792458 / f)) + 7.3)) / 10;
    r.hpbw = Math.round(100 * 70 * (299.792458 / f) / r.dish) / 100; }
  // nearest Handbook band to a given frequency (by log distance), e.g. our 2320 -> 2304, 3400 -> 3456
  function nearestBand(f, tbl) { let best = null, bd = 1e9;
    for (const k of Object.keys(tbl || NOISE).map(Number)) { const d = Math.abs(Math.log(f / k)); if (d < bd) { bd = d; best = k; } } return best; }
  const api = { R, D_MEAN, ETA, K, T_MOON, MOON_R_KM, TABLE_LOSS, NOISE, BASE, nearestBand };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LinkTables = api;
})(globalThis);   // globalThis is window in a browser
