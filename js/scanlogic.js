/* The scanner page's compass, motion, field-of-view and save rules and wording, with no page in them (no document, no window): what the
 * compass offset is, how fast the phone is turning, what to say about a calibration or a saved scan. js/scan.js reads the sensors and the page,
 * calls these, and draws or writes what comes back. */
(function (root) {
  'use strict';
  // Stryker disable next-line all: module wrapper (Node require, browser global)
  const O = (typeof module !== 'undefined' && module.exports) ? require('./orient.js') : root.Orient;
  const norm = O.norm360;

  // ---- compass ----
  // iOS: alpha has an arbitrary zero and webkitCompassHeading is the true-ish compass. Returns the offset learned from this reading while the phone
  // is upright (within 40 degrees of the horizon), smoothed into the earlier estimate (null = none yet).
  function learnOffset(auto, wch, e) {
    const ae = O.azEl(O.cameraBasis(e.alpha, e.beta, e.gamma, 0).f);
    if (!(Math.abs(ae.el) < 40)) return auto;
    const cand = norm(wch - ae.az);
    return auto === null ? cand : norm(auto + 0.1 * (((cand - auto + 540) % 360) - 180));
  }
  // s = { manualOffset, absolute, autoOffset }: the offset added to the sensor azimuth to get true azimuth (before the magnetic declination).
  const baseOffset = s => (s.manualOffset !== null ? s.manualOffset : (s.absolute ? 0 : (s.autoOffset !== null ? s.autoOffset : 0)));
  const calibrated = s => s.manualOffset !== null || s.absolute || s.autoOffset !== null;
  // The new manual offset so that the crosshair (reading p.az with the current base offset) reads trueAz.
  const manualOffsetFor = (s, trueAz, p) => norm(baseOffset(s) + (trueAz - p.az));
  function calibrationText(trueAz, label, p, trueEl) {
    return 'Compass set so the crosshair reads ' + trueAz.toFixed(0) + '° (' + label + ')' +
      (trueEl != null ? '. Sensor elevation read ' + p.el.toFixed(1) + '° vs true ' + trueEl.toFixed(1) + '°.' : '.');
  }
  const markText = p => 'Marked: obstruction at ' + p.az.toFixed(0) + '° is ' + p.el.toFixed(1) + '° high (±5°).';
  // Where the Sun or Moon is now: { r } with the topocentric position, or { error } when there is no location or it is below the horizon.
  function bodyAt(A, name, lat, lon, t) {
    if (lat === null || lat === undefined) return { error: 'Set your location first: tap "Use GPS", or save a location in the planner.' };
    const jd = A.julian(t), r = A.topo(name === 'sun' ? A.sunVec(jd) : A.moonVec(jd), A.gmstDeg(jd), lat, lon);
    return r.el < 0 ? { error: 'The ' + name + ' is below the horizon at your location right now.' } : { r };
  }

  // ---- motion ----
  // Angular speed in degrees per second between the previous pose ({ b: basis, t: ms }) and this one; keeps `speed` when it cannot be told.
  function turnSpeed(prev, basis, now, speed) {
    if (!prev) return speed;
    const dt = (now - prev.t) / 1000;
    return dt > 0 ? Math.max(O.angleBetween(basis.f, prev.b.f), O.angleBetween(basis.r, prev.b.r)) / dt : speed;
  }
  // The panorama picture is only extended once the view has moved 2.5 degrees (keeps the phone cool).
  const viewMoved = (basis, last) => !last || O.angleBetween(basis.f, last.f) > 2.5 || O.angleBetween(basis.r, last.r) > 2.5;

  // ---- field of view measurement ----
  const fovText = e => 'Measuring FOV: pan slowly left and right across a textured scene (obstructions, buildings). ' +
    (e ? e.n + ' samples, ' + e.spanDeg.toFixed(0) + '° panned, now ' + e.fovDeg.toFixed(1) + '° ±' + e.spreadDeg.toFixed(1) : 'collecting…');
  const fovDone = e => !!e && e.n >= 12 && e.spanDeg >= 60 && e.spreadDeg < 2.5;
  // The outcome of a finished measurement: { ok, message, value (text, when ok) }.
  function fovResult(e) {
    if (e.fovDeg < 35 || e.fovDeg > 115) return { ok: false, message: 'Measured ' + e.fovDeg.toFixed(1) + '°, which is implausible for a phone camera. Try again on a scene with more texture, panning slowly.' };
    return { ok: true, value: e.fovDeg.toFixed(1), message: 'Camera field of view measured: ' + e.fovDeg.toFixed(1) + '° (±' + e.spreadDeg.toFixed(1) + ', ' + e.n +
      ' samples over ' + e.spanDeg.toFixed(0) + '°). Applied and remembered on this phone. Re-measure if you change lens or zoom.' };
  }
  const fovStopped = e => (e ? 'Stopped. Latest estimate was ' + e.fovDeg.toFixed(1) + '° (not applied).' : 'Stopped.');

  // ---- saving ----
  const esc = t => String(t).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const newSiteId = (now, rnd) => now.toString(36) + rnd.toString(36).slice(2, 5);
  const targetLabel = site => '<option value="current">' + (site ? 'Update site: ' + site.name.replace(/[<>&"]/g, '') : 'Update my working profile') +
    '</option><option value="new">➕ A new site (a different place)…</option>';
  const gpsFallbackText = cur => 'Could not get a GPS fix. Use the planner\'s saved location (' + cur.lat.toFixed(4) + ', ' + cur.lon.toFixed(4) + ') for this new site?';
  // Degrees of the horizon that are obstructed by type k (0 solid, 1 deciduous, 2 evergreen; untagged is solid).
  const degOfType = (hz, k) => Math.round(hz.el.reduce((n, e, i) => n + (e > 0 && ((hz.ty && hz.ty[i]) || 0) === k ? 1 : 0), 0) * hz.bin);
  // The lines of the result card after a save. o = { m (merged planner state), newSite, photo, wantPhoto (a picture was asked for and there is one to send), synced }.
  function savedLines(o) {
    // Stryker disable next-line ArrayDeclaration: with no sites list the fallback array is searched for an id and finds none, whatever it holds
    const m = o.m, hz = m.horizon, site = m.activeSite && (m.sites || []).find(s => s.id === m.activeSite);
    const where = site ? '<b>' + esc(site.name) + '</b>' : 'your working profile';
    const lines = ['Updated ' + where + (o.newSite ? ' (new site)' : '') + ' with this scan.',
      'Obstructions: ' + degOfType(hz, 0) + '° solid, ' + degOfType(hz, 1) + '° deciduous, ' + degOfType(hz, 2) + '° evergreen; highest ' + Math.max(0, ...hz.el).toFixed(0) + '°.'];
    const sug = hz.tq ? hz.tq.filter((q, i) => q >= 0 && q <= 100 && hz.el[i] > 0).length : 0;
    if (sug) lines.push(Math.round(sug * hz.bin) + '° were typed by the suggester; review them on the obstructions page.');
    lines.push(o.photo ? 'Panorama picture uploaded (' + o.photo.kb + ' KB).' : (o.wantPhoto ? '<b>Panorama picture was NOT uploaded</b>; the profile was saved without it.' : 'No panorama picture saved.'));
    lines.push(o.synced ? 'Synced to your server and kept in saved profiles. The planner on your PC now has it.' : '<b>Not reached the server.</b> Saved on this phone only; it will sync when you are back online.');
    return lines;
  }
  // The result card's colour and title: green only when it reached the server and any picture asked for went too.
  const saveVerdict = (synced, photoOk) => ({ kind: synced && photoOk ? 'good' : 'warn', title: synced ? '✓ Saved' : '⚠ Saved on this phone only' });
  const downloadJson = m => JSON.stringify({ lat: m.lat, lon: m.lon, bin: m.horizon.bin, el: m.horizon.el, ty: m.horizon.ty }, null, 1);

  const api = { learnOffset, baseOffset, calibrated, manualOffsetFor, calibrationText, markText, bodyAt, turnSpeed, viewMoved, fovText, fovDone, fovResult, fovStopped,
    esc, newSiteId, targetLabel, gpsFallbackText, degOfType, savedLines, saveVerdict, downloadJson };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ScanLogic = api;
})(globalThis);   // globalThis is window in a browser
