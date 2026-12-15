/* The numbers and tables on data.html, built from the model so the page cannot disagree with what the planner uses.
 * build(w) takes the loaded models ({ Model, Tagger, Link, SkyFeatures, Astro, Atmos, Echo, QsoMap, RainProp, SkedLoss, SegType }) and returns { text: { id: string }, html: { id: html } },
 * keyed by the id of the element each result belongs in. The page script (js/data.js) only writes them into the page. */
(function (root) {
  'use strict';
  const BANDS = [[50, '6 m'], [70, '4 m'], [144, '2 m'], [222, '1.25 m'], [432, '70 cm'], [902, '33 cm'], [1296, '23 cm'], [2304, '13 cm (Americas)'], [2320, '13 cm (Europe)'], [3400, '9 cm'], [5760, '6 cm'], [10368, '3 cm'], [24048, '1.2 cm'], [47088, '6 mm'], [77184, '4 mm']];
  const row = (cells, th) => '<tr>' + cells.map(c => '<' + (th ? 'th' : 'td') + '>' + c + '</' + (th ? 'th' : 'td') + '>').join('') + '</tr>';
  // The camera AI's limits and sizes (section 7).
  function aiNumbers(G) {
    const mb = n => (n / 1e6).toFixed(1), pct = v => Math.round(v * 100);
    return { aiBand: pct(G.BAND), aiUnsure: pct(G.UNSURE_BELOW), aiFoliage: pct(G.MIN_FOLIAGE_CONF), aiVotes: G.MIN_VOTES, aiSide: G.MODEL.longSide,
      aiSize: mb(G.MODEL.bytes), aiSize2: mb(G.MODEL.bytes), aiRuntime: mb(G.RUNTIME.bytes), aiRuntime2: mb(G.RUNTIME.bytes) };
  }
  function part1(w, out) {
    const M = w.Model, T = w.Tagger, Lk = w.Link;
    out.text.vSpec = M.SPEC;
    out.text.vCmb = M.CMB;
    out.text.vSkedSpan = w.SkedLoss.SPAN_DB;
    const F = Lk.MOON_PHASE_FIT;
    out.text.vTmoon = Lk.T_MOON; out.text.vTmoon2 = Lk.T_MOON; out.text.vMoonA = F.a; out.text.vMoonB = String(F.b).replace('-', '\u2212');
    out.text.vG0 = M.GRADE[0];
    out.text.vG1 = M.GRADE[1];
    out.text.vMapCell = w.QsoMap.CELL; out.text.vMapEvery = w.QsoMap.EVERY;
    const WX = w.RainProp.WX_MATTERS;
    out.text.vWxRain = WX.rainMmh; out.text.vWxCloud = WX.cloudMm; out.text.vWxEl = WX.elDeg; out.text.vWxDb = WX.db;
    out.text.mBare = M.DEF_LOSS.decid_bare;
    out.text.mLeaf = M.DEF_LOSS.decid_leaf;
    out.text.mEver = M.DEF_LOSS.evergreen;
    out.text.tropicsDeg = M.TROPICS_DEG;
    const Z = M.SEASON;
    out.text.seasonRule = 'leaf from day ' + Z.start + ' to ' + Z.end + ' at ' + Z.refLat + '° latitude; the start is ' + Z.startPerDeg + ' days later and the end ' + Z.endPerDeg + ' days earlier per degree of latitude away from the equator, held at ' + Z.minLat + '° and ' + Z.maxLat + '°';
    out.text.depthList = M.DEPTHS.map(d => d.label.replace(/ \(.*/, '') + ' ' + d.m + ' m').join(', ');
    out.text.tagConf = T.MIN_CONF.map((v, i) => Math.round(v * 100) + '% (' + T.NAMES[i] + ')').join(', ');
    Object.assign(out.text, aiNumbers(w.SegType));
  }
  function part2(w, out) {
    const M = w.Model;
    const F = w.SkyFeatures, A = w.Astro, fmtRa = d => { const h = d / 15; return Math.floor(h) + 'h ' + String(Math.floor((h % 1) * 60)).padStart(2, '0') + 'm'; }, fmtDec = d => (d < 0 ? '\u2212' : '+') + Math.abs(d).toFixed(1) + '\u00b0';
    out.html.featTable = row(['Feature', 'RA (J2000)', 'Dec (J2000)', 'Galactic l, b', 'In our noise map?', 'Note'], true) + F.list.map(f => { const g = f.l !== undefined ? { l: f.l, b: f.b } : A.eqToGal(f.ra, f.dec);
      return row([f.name, f.l !== undefined ? '\u2014' : fmtRa(f.ra), f.l !== undefined ? '\u2014' : fmtDec(f.dec), g.l.toFixed(1) + '\u00b0, ' + g.b.toFixed(1) + '\u00b0', f.inMap ? 'yes' : '<b>no</b>', f.note]); }).join('');
    out.html.coldTable = row(['Coldest patch (from the map)', 'Galactic l, b', 'Brightness at 408 MHz'], true) + M.coldSpots(3, 25).map((c, i) => row(['Cold patch ' + (i + 1), c.l.toFixed(0) + '\u00b0, ' + c.b.toFixed(0) + '\u00b0', c.t.toFixed(1) + ' K'])).join('');
    out.html.hotTable = row(['Brightest patches away from the plane (from the map)', 'Galactic l, b', 'Brightness at 408 MHz'], true) + M.hotSpots(3, 14, 8).map((c, i) => row(['Patch ' + (i + 1), c.l.toFixed(0) + '\u00b0, ' + c.b.toFixed(0) + '\u00b0', c.t.toFixed(0) + ' K'])).join('');
  }
  function part3(w, out) {
    const Lk = w.Link;
    const nbs = Object.keys(Lk.TABLE_LOSS);
    // Stryker disable next-line UnaryOperator: the wavelength is squared in the path loss, so the sign of the frequency does not matter
    out.html.linkLossTable = row(['Band (MHz)', 'Handbook Table 30.7 path loss (dB)', 'Our eq. (2) at mean distance (dB)', 'Typical station (Table 30.9)'], true) + nbs.map(f => { const b = Lk.BASE[f]; return row([f, Lk.TABLE_LOSS[f].toFixed(1), Lk.pathLossDb(+f).toFixed(1), b ? b.ant + ', ' + b.gain + ' dBi, ' + b.pw + ' W' : '\u2014']); }).join('');
    out.html.linkNoiseTable = row(['Band (MHz)', 'Atmosphere K', 'Moon K', 'Sidelobes/ground K', 'Receiver K', 'Total system K (Table 30.8)'], true) + Object.keys(Lk.NOISE).map(f => { const n = Lk.NOISE[f]; return row([f, n.atm, n.moon, n.side, n.tr, n.ts]); }).join('');
  }
  function part4(w, out) {
    const M = w.Model, Lk = w.Link;
    const beams = [0, 5, 10, 20];
    out.html.skyTable = row(['Band', 'Coldest sky (K), no beam'].concat(beams.slice(1).map(b => 'Coldest, ' + b + '° beam (K)')).concat(['Galactic pole (K)', 'Galactic centre, no beam (K)', 'Galactic centre, 10° beam (K)']), true) +
      BANDS.map(([f, n]) => row([n + ' (' + f + ' MHz)'].concat(beams.map(b => M.tCold(f, b).toFixed(1)), [M.tSky(0, 90, f, 0).toFixed(1), Math.round(M.tSky(0, 0, f, 0)), Math.round(M.tSky(0, 0, f, 10))]))).join('');
    out.html.sunFluxTable = row(['Frequency (MHz)', 'Median solar flux (sfu = 10<sup>-22</sup> W/m²/Hz), ' + Lk.SUN_FLUX_DATES], true) + Object.keys(Lk.SUN_FLUX).map(f => row([f, Lk.SUN_FLUX[f]])).join('');
    out.html.sunTable = row(['Band', 'Flux used (sfu)', 'Typical beamwidth (Handbook, or W5LUA station)', 'Typical system noise (K)', 'Sun noise at beam centre (K)', 'Default keep-out radius'], true) + BANDS.map(([f, n]) => { const b = Lk.nearestBand(f, Lk.BASE), hp = Lk.BASE[b].hpbw, ts = Lk.NOISE[Lk.nearestBand(f, Lk.NOISE)].ts; return row([n + ' (' + f + ' MHz)', Lk.sunFluxSfu(f).toFixed(0), hp + '°', ts, Math.round(Lk.sunAntTemp(f, hp, 0)), Lk.sunKeepDefault(f) + '°']); }).join('');
    out.html.ituTable = row(['Frequency (MHz)', 'γ (dB/m)', 'A<sub>m</sub> (dB)'], true) + M.ITU_WOODLAND.map(r => row([r[0], r[1], r[2]])).join('');
  }
  function part5(w, out) {
    const M = w.Model, Lk = w.Link;
    const depths = M.DEPTHS.map(d => d.m);
    out.html.lossTable = row(['Band', 'γ used (dB/m)', 'A<sub>m</sub> used (dB)'].concat(depths.map(d => d + ' m, in leaf (dB)')).concat(['4 m, bare (dB)']), true) +
      // Stryker disable next-line StringLiteral: any season other than 'bare' is read as in leaf, so an empty season gives the same losses
      BANDS.map(([f, n]) => { const w = M.woodland(f); return row([n + ' (' + f + ' MHz)' + (w.extrapolated ? ' <span class="tag t-assume">extrapolated</span>' : ''), w.gamma.toFixed(3), w.am.toFixed(1)].concat(depths.map(d => M.lossDb(1, f, 'leaf', {}, d).toFixed(2)), [M.lossDb(1, f, 'bare', {}, 4).toFixed(2)])); }).join('');
    const pen = (f, r) => { const n = Lk.NOISE[Lk.nearestBand(f, Lk.NOISE)], cold = M.tCold(f, 0); return 10 * Math.log10((n.ts + (r - 1) * cold) / n.ts); };
      out.html.gradeImpactTable = row(['Band', 'Coldest sky (K)', 'Typical system noise (K)', 'Cost of "good" limit (' + M.GRADE[0] + '×) (dB)', 'Cost of "ok" limit (' + M.GRADE[1] + '×) (dB)', 'Cost of 100× (Galactic plane) (dB)'], true) +
        BANDS.map(([f, n]) => row([n + ' (' + f + ' MHz)', M.tCold(f, 0).toFixed(1), Lk.NOISE[Lk.nearestBand(f, Lk.NOISE)].ts, pen(f, M.GRADE[0]).toFixed(2), pen(f, M.GRADE[1]).toFixed(2), pen(f, 100).toFixed(1)])).join(''); 
  }
  function part6(w, out) {
    const M = w.Model;
    const hasFit = M.AM_FITS;
    out.html.amFitTable = row(['Frequency (MHz)', 'Our A<sub>m</sub> (dB)'].concat(hasFit.map(x => x.place + ' (dB)')), true) + [144, 432, 949, 1296, 2320, 3400].map(f => row([f, M.woodland(f).am.toFixed(1)].concat(hasFit.map(x => (x.a1 * Math.pow(f, x.alpha)).toFixed(1))))).join('');
    // Stryker disable next-line EqualityOperator: no depth-table band is exactly 230 MHz
    out.html.foliageModelsTable = row(['Band', 'Depth (m)', 'Ours, in leaf (dB)', 'Weissberger (dB)', 'ITU slant-path eq. (4), 30° elevation (dB)'], true) + [[144, 4], [432, 2], [432, 4], [432, 8], [432, 15], [1296, 4], [2320, 4], [5760, 4]].map(([f, d]) => row([f + ' MHz', d, M.lossDb(1, f, 'leaf', {}, d).toFixed(2), (f < 230 ? M.weissberger(f, d).toFixed(2) + ' (outside its 230 MHz–95 GHz range)' : M.weissberger(f, d).toFixed(2)), M.ituSlant(f, d, 30).toFixed(2)])).join('');
  }
  function part7(w, out) {
    const Lk = w.Link;
    const At = w.Atmos, src = f => { const b = Lk.BASE[Lk.nearestBand(f, Lk.BASE)], nb = Lk.nearestBand(f, Lk.BASE);
        // Stryker disable next-line EqualityOperator: the log of a band ratio never lands exactly on 0.1
        return Math.abs(Math.log(nb / f)) > 0.1 ? 'none found (uses ' + nb + ' MHz)' : b.src === 'w5lua' ? 'W5LUA 2021 (' + b.ant + ', ' + b.pw + ' W)' : 'Handbook Table 30.9 (' + b.ant + ', ' + b.pw + ' W)'; };
      // Stryker disable next-line EqualityOperator: the log of a band ratio never lands exactly on 0.1
      const nz = f => { const n = Lk.NOISE[Lk.nearestBand(f)]; return Math.abs(Math.log(Lk.nearestBand(f) / f)) > 0.1 ? 'nearest row' : n.ours ? 'ours' : 'Handbook Table 30.8'; };
      out.html.bandTable = row(['Band', 'Frequency used (MHz)', 'Typical station', 'Noise row', 'Partner system noise (K)'], true) + BANDS.map(([f, n]) => row([n, f, src(f), nz(f), Math.round(Lk.NOISE[Lk.nearestBand(f)].ts)])).join('');
      // Stryker disable next-line EqualityOperator: no listed band is exactly 1000 MHz
      out.html.atmTable = row(['Band', 'Zenith (dB)', 'At 30° (dB)', 'At 10° (dB)', 'At 2° (dB)', 'Echo at 10°, both ways (dB)', 'Noise at 10° (K)'], true) + BANDS.filter(([f]) => f >= 1000).map(([f, n]) => row([n + ' (' + f + ' MHz)', At.zenithDb(f).toFixed(3), At.slantDb(f, 30).toFixed(2), At.slantDb(f, 10).toFixed(2), At.slantDb(f, 2).toFixed(1), (2 * At.slantDb(f, 10)).toFixed(2), At.noiseK(f, 10).toFixed(1)])).join(''); 
  }
  function part8(w, out) {
    const Lk = w.Link;
    const Ec = w.Echo, med = []; if (Ec) {
        for (let t = Date.UTC(2010, 0, 1); t < Date.UTC(2011, 0, 1); t += 3600000) if (Ec.librationVec(t, 40, -75).el > 0) med.push(2 * Ec.dopplerHalfHz(1000, t, { lat: 40, lon: -75 }));
        med.sort((x, y) => x - y); const m1 = med[med.length >> 1];
        out.text.vSpreadMed = m1.toFixed(1); out.text.vSpreadMax = med[med.length - 1].toFixed(1);
        out.html.echoTable = row(['Band', 'Half the echo from inside (fraction of radius)', 'Typical beam', 'Echo missed by that beam (dB)', 'Same, profile held at 8 GHz (dB)', 'Median spread, limb to limb (Hz)', 'Half the power within (Hz)', 'Lost in 2.7 Hz (JT65A) (dB)', 'Lost in 50 Hz (CW) (dB)'], true) + BANDS.map(([f, n]) => {
          // Stryker disable next-line EqualityOperator: no listed band is exactly 8000 MHz
          const hp = Lk.BASE[Lk.nearestBand(f, Lk.BASE)].hpbw, sp = Ec.spectrum(f, { beamA: hp, beamB: hp }), f0 = m1 / 2 * f / 1000, ext = f > 8000;
          return row([n + ' (' + f + ' MHz)' + (ext ? ' <span class="tag t-assume">extrapolated</span>' : ''), Ec.radiusFor(f, 0.5).toFixed(2), hp + '°', Ec.beamLossDb(f, hp, hp).toFixed(2), ext ? Ec.beamLossDb(f, hp, hp, 384400, { extrapolateAbove8: false }).toFixed(2) : '\u2014', (2 * f0).toFixed(f0 < 5 ? 1 : 0), (Ec.acfWidths(sp).w50 * 2 * f0).toFixed(f0 < 5 ? 1 : 0), Ec.spreadLossDb(sp, f0, 2.7).toFixed(1), Ec.spreadLossDb(sp, f0, 50).toFixed(1)]); }).join(''); } 
  }
  function build(w) {
    const out = { text: {}, html: {} };
    for (const part of [part1, part2, part3, part4, part5, part6, part7, part8]) part(w, out);
    return out;
  }
  const api = { build };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DataTables = api;
})(globalThis);   // globalThis is window in a browser
