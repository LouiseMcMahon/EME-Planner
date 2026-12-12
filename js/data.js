/* Fills the numbers on data.html straight from the model, so the page cannot disagree with what the planner uses. */
(function () {
  'use strict';
  const M = window.Model, T = window.Tagger, $ = id => document.getElementById(id);
  const BANDS = [[50, '6 m'], [70, '4 m'], [144, '2 m'], [222, '1.25 m'], [432, '70 cm'], [902, '33 cm'], [1296, '23 cm'], [2304, '13 cm (Americas)'], [2320, '13 cm (Europe)'], [3400, '9 cm'], [5760, '6 cm'], [10368, '3 cm'], [24048, '1.2 cm'], [47088, '6 mm'], [77184, '4 mm']];
  const row = (cells, th) => '<tr>' + cells.map(c => '<' + (th ? 'th' : 'td') + '>' + c + '</' + (th ? 'th' : 'td') + '>').join('') + '</tr>';
  $('vSpec').textContent = M.SPEC; $('vCmb').textContent = M.CMB;
  if (window.Link && $('vTmoon')) $('vTmoon').textContent = window.Link.T_MOON;
  if (window.Link && $('vTmoon2')) { const F = window.Link.MOON_PHASE_FIT; $('vTmoon2').textContent = window.Link.T_MOON; $('vMoonA').textContent = F.a; $('vMoonB').textContent = String(F.b).replace('-', '\u2212'); }
  $('vG0').textContent = M.GRADE[0]; $('vG1').textContent = M.GRADE[1];
  $('mBare').textContent = M.DEF_LOSS.decid_bare; $('mLeaf').textContent = M.DEF_LOSS.decid_leaf; $('mEver').textContent = M.DEF_LOSS.evergreen;
  $('depthList').textContent = M.DEPTHS.map(d => d.label.replace(/ \(.*/, '') + ' ' + d.m + ' m').join(', ');
  $('tagConf').textContent = T.MIN_CONF.map((v, i) => Math.round(v * 100) + '% (' + T.NAMES[i] + ')').join(', ');

  const F = window.SkyFeatures, A = window.Astro, fmtRa = d => { const h = d / 15; return Math.floor(h) + 'h ' + String(Math.floor((h % 1) * 60)).padStart(2, '0') + 'm'; }, fmtDec = d => (d < 0 ? '\u2212' : '+') + Math.abs(d).toFixed(1) + '\u00b0';
  $('featTable').innerHTML = row(['Feature', 'RA (J2000)', 'Dec (J2000)', 'Galactic l, b', 'In our noise map?', 'Note'], true) + F.list.map(f => { const g = f.l !== undefined ? { l: f.l, b: f.b } : A.eqToGal(f.ra, f.dec);
    return row([f.name, f.l !== undefined ? '\u2014' : fmtRa(f.ra), f.l !== undefined ? '\u2014' : fmtDec(f.dec), g.l.toFixed(1) + '\u00b0, ' + g.b.toFixed(1) + '\u00b0', f.inMap ? 'yes' : '<b>no</b>', f.note]); }).join('');
  $('coldTable').innerHTML = row(['Coldest patch (from the map)', 'Galactic l, b', 'Brightness at 408 MHz'], true) + M.coldSpots(3, 25).map((c, i) => row(['Cold patch ' + (i + 1), c.l.toFixed(0) + '\u00b0, ' + c.b.toFixed(0) + '\u00b0', c.t.toFixed(1) + ' K'])).join('');
  $('hotTable').innerHTML = row(['Brightest patches away from the plane (from the map)', 'Galactic l, b', 'Brightness at 408 MHz'], true) + M.hotSpots(3, 14, 8).map((c, i) => row(['Patch ' + (i + 1), c.l.toFixed(0) + '\u00b0, ' + c.b.toFixed(0) + '\u00b0', c.t.toFixed(0) + ' K'])).join('');
  const Lk = window.Link, nbs = Object.keys(Lk.TABLE_LOSS);
  $('linkLossTable').innerHTML = row(['Band (MHz)', 'Handbook Table 30.7 path loss (dB)', 'Our eq. (2) at mean distance (dB)', 'Typical station (Table 30.9)'], true) + nbs.map(f => { const b = Lk.BASE[f]; return row([f, Lk.TABLE_LOSS[f].toFixed(1), Lk.pathLossDb(+f).toFixed(1), b ? b.ant + ', ' + b.gain + ' dBi, ' + b.pw + ' W' : '\u2014']); }).join('');
  $('linkNoiseTable').innerHTML = row(['Band (MHz)', 'Atmosphere K', 'Moon K', 'Sidelobes/ground K', 'Receiver K', 'Total system K (Table 30.8)'], true) + Object.keys(Lk.NOISE).map(f => { const n = Lk.NOISE[f]; return row([f, n.atm, n.moon, n.side, n.tr, n.ts]); }).join('');
  const beams = [0, 5, 10, 20];
  $('skyTable').innerHTML = row(['Band', 'Coldest sky (K), no beam'].concat(beams.slice(1).map(b => 'Coldest, ' + b + '° beam (K)')).concat(['Galactic pole (K)', 'Galactic centre, no beam (K)', 'Galactic centre, 10° beam (K)']), true) +
    BANDS.map(([f, n]) => row([n + ' (' + f + ' MHz)'].concat(beams.map(b => M.tCold(f, b).toFixed(1)), [M.tSky(0, 90, f, 0).toFixed(1), Math.round(M.tSky(0, 0, f, 0)), Math.round(M.tSky(0, 0, f, 10))]))).join('');
  $('sunFluxTable').innerHTML = row(['Frequency (MHz)', 'Median solar flux (sfu = 10<sup>-22</sup> W/m²/Hz), ' + Lk.SUN_FLUX_DATES], true) + Object.keys(Lk.SUN_FLUX).map(f => row([f, Lk.SUN_FLUX[f]])).join('');
  $('sunTable').innerHTML = row(['Band', 'Flux used (sfu)', 'Typical beamwidth (Handbook, or W5LUA station)', 'Typical system noise (K)', 'Sun noise at beam centre (K)', 'Default keep-out radius'], true) + BANDS.map(([f, n]) => { const b = Lk.nearestBand(f, Lk.BASE), hp = Lk.BASE[b].hpbw, ts = Lk.NOISE[Lk.nearestBand(f, Lk.NOISE)].ts; return row([n + ' (' + f + ' MHz)', Lk.sunFluxSfu(f).toFixed(0), hp + '°', ts, Math.round(Lk.sunAntTemp(f, hp, 0)), Lk.sunKeepDefault(f) + '°']); }).join('');
  $('ituTable').innerHTML = row(['Frequency (MHz)', 'γ (dB/m)', 'A<sub>m</sub> (dB)'], true) + M.ITU_WOODLAND.map(r => row([r[0], r[1], r[2]])).join('');
  const depths = M.DEPTHS.map(d => d.m);
  $('lossTable').innerHTML = row(['Band', 'γ used (dB/m)', 'A<sub>m</sub> used (dB)'].concat(depths.map(d => d + ' m, in leaf (dB)')).concat(['4 m, bare (dB)']), true) +
    BANDS.map(([f, n]) => { const w = M.woodland(f); return row([n + ' (' + f + ' MHz)' + (w.extrapolated ? ' <span class="tag t-assume">extrapolated</span>' : ''), w.gamma.toFixed(3), w.am.toFixed(1)].concat(depths.map(d => M.lossDb(1, f, 'leaf', {}, d).toFixed(2)), [M.lossDb(1, f, 'bare', {}, 4).toFixed(2)])); }).join('');
  { const Lk2 = window.Link, pen = (f, r) => { const n = Lk2.NOISE[Lk2.nearestBand(f, Lk2.NOISE)], cold = M.tCold(f, 0); return 10 * Math.log10((n.ts + (r - 1) * cold) / n.ts); };
    $('gradeImpactTable').innerHTML = row(['Band', 'Coldest sky (K)', 'Typical system noise (K)', 'Cost of "good" limit (' + M.GRADE[0] + '×) (dB)', 'Cost of "ok" limit (' + M.GRADE[1] + '×) (dB)', 'Cost of 100× (Galactic plane) (dB)'], true) +
      BANDS.map(([f, n]) => row([n + ' (' + f + ' MHz)', M.tCold(f, 0).toFixed(1), Lk2.NOISE[Lk2.nearestBand(f, Lk2.NOISE)].ts, pen(f, M.GRADE[0]).toFixed(2), pen(f, M.GRADE[1]).toFixed(2), pen(f, 100).toFixed(1)])).join(''); }
  const hasFit = M.AM_FITS;
  $('amFitTable').innerHTML = row(['Frequency (MHz)', 'Our A<sub>m</sub> (dB)'].concat(hasFit.map(x => x.place + ' (dB)')), true) + [144, 432, 949, 1296, 2320, 3400].map(f => row([f, M.woodland(f).am.toFixed(1)].concat(hasFit.map(x => (x.a1 * Math.pow(f, x.alpha)).toFixed(1))))).join('');
  $('foliageModelsTable').innerHTML = row(['Band', 'Depth (m)', 'Ours, in leaf (dB)', 'Weissberger (dB)', 'ITU slant-path eq. (4), 30° elevation (dB)'], true) + [[144, 4], [432, 2], [432, 4], [432, 8], [432, 15], [1296, 4], [2320, 4], [5760, 4]].map(([f, d]) => row([f + ' MHz', d, M.lossDb(1, f, 'leaf', {}, d).toFixed(2), (f < 230 ? M.weissberger(f, d).toFixed(2) + ' (outside its 230 MHz–95 GHz range)' : M.weissberger(f, d).toFixed(2)), M.ituSlant(f, d, 30).toFixed(2)])).join('');
  // bands and atmosphere (2026-12-12)
  { const Lk3 = window.Link, At = window.Atmos, src = f => { const b = Lk3.BASE[Lk3.nearestBand(f, Lk3.BASE)], nb = Lk3.nearestBand(f, Lk3.BASE);
      return Math.abs(Math.log(nb / f)) > 0.1 ? 'none found (uses ' + nb + ' MHz)' : b.src === 'w5lua' ? 'W5LUA 2021 (' + b.ant + ', ' + b.pw + ' W)' : 'Handbook Table 30.9 (' + b.ant + ', ' + b.pw + ' W)'; };
    const nz = f => { const n = Lk3.NOISE[Lk3.nearestBand(f)]; return Math.abs(Math.log(Lk3.nearestBand(f) / f)) > 0.1 ? 'nearest row' : n.ours ? 'ours' : 'Handbook Table 30.8'; };
    if ($('bandTable')) $('bandTable').innerHTML = row(['Band', 'Frequency used (MHz)', 'Typical station', 'Noise row', 'Partner system noise (K)'], true) + BANDS.map(([f, n]) => row([n, f, src(f), nz(f), Math.round(Lk3.NOISE[Lk3.nearestBand(f)].ts)])).join('');
    if ($('atmTable')) $('atmTable').innerHTML = row(['Band', 'Zenith (dB)', 'At 30° (dB)', 'At 10° (dB)', 'At 2° (dB)', 'Echo at 10°, both ways (dB)', 'Noise at 10° (K)'], true) + BANDS.filter(([f]) => f >= 1000).map(([f, n]) => row([n + ' (' + f + ' MHz)', At.zenithDb(f).toFixed(3), At.slantDb(f, 30).toFixed(2), At.slantDb(f, 10).toFixed(2), At.slantDb(f, 2).toFixed(1), (2 * At.slantDb(f, 10)).toFixed(2), At.noiseK(f, 10).toFixed(1)])).join(''); }
  // the Moon as a reflector: narrow beams and echo spreading (js/echo.js)
  { const Ec = window.Echo, Lk4 = window.Link, med = []; if ($('echoTable') && Ec) {
      for (let t = Date.UTC(2010, 0, 1); t < Date.UTC(2011, 0, 1); t += 3600000) if (Ec.librationVec(t, 40, -75).el > 0) med.push(2 * Ec.dopplerHalfHz(1000, t, { lat: 40, lon: -75 }));
      med.sort((x, y) => x - y); const m1 = med[med.length >> 1];
      if ($('vSpreadMed')) $('vSpreadMed').textContent = m1.toFixed(1); if ($('vSpreadMax')) $('vSpreadMax').textContent = med[med.length - 1].toFixed(1);
      $('echoTable').innerHTML = row(['Band', 'Half the echo from inside (fraction of radius)', 'Typical beam', 'Echo missed by that beam (dB)', 'Same, profile held at 8 GHz (dB)', 'Median spread, limb to limb (Hz)', 'Half the power within (Hz)', 'Lost in 2.7 Hz (JT65A) (dB)', 'Lost in 50 Hz (CW) (dB)'], true) + BANDS.map(([f, n]) => {
        const hp = Lk4.BASE[Lk4.nearestBand(f, Lk4.BASE)].hpbw, sp = Ec.spectrum(f, { beamA: hp, beamB: hp }), f0 = m1 / 2 * f / 1000, ext = f > 8000;
        return row([n + ' (' + f + ' MHz)' + (ext ? ' <span class="tag t-assume">extrapolated</span>' : ''), Ec.radiusFor(f, 0.5).toFixed(2), hp + '°', Ec.beamLossDb(f, hp, hp).toFixed(2), ext ? Ec.beamLossDb(f, hp, hp, 384400, { extrapolateAbove8: false }).toFixed(2) : '\u2014', (2 * f0).toFixed(f0 < 5 ? 1 : 0), (Ec.acfWidths(sp).w50 * 2 * f0).toFixed(f0 < 5 ? 1 : 0), Ec.spreadLossDb(sp, f0, 2.7).toFixed(1), Ec.spreadLossDb(sp, f0, 50).toFixed(1)]); }).join(''); } }
})();
