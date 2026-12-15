/* The scanner page's decisions and wording with no page in them (no document, no window, no canvas): what to tell the person holding the
 * phone, the heading and compass text, the tag counts, the heading window on the coverage strip, and how a finished scan is merged into the
 * planner's saved state. scan.js reads the page and the camera, calls these, and draws or writes what comes back. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, norm = a => ((a % 360) + 360) % 360;
  const DEFAULT_FOV = 69;

  // Focal length in pixels for a frame of W x H and a field of view in degrees (the long side), 69 degrees when it is empty or not a number.
  const focalPx = (W, H, fovDeg) => (Math.max(W, H) / 2) / Math.tan((parseFloat(fovDeg) || DEFAULT_FOV) / 2 * D2R);

  // What to tell the person, in priority order. info = { calibrated, fovCal (measuring the field of view), fovText, paused, steady, needUp, needDown } (needUp/needDown in degrees).
  function hintFor(info) {
    if (!info.calibrated) return 'Hold the phone upright (portrait) so the compass can settle, or calibrate on Sun/Moon/landmark';
    if (info.fovCal) return info.fovText;
    if (info.paused) return 'Paused';
    if (!info.steady) return 'Slow down — turn more gently';
    if (info.needUp > 0.1) return '⬆ Tilt up — the top of the obstruction is above the picture';
    if (info.needDown > 0.1) return '⬇ Tilt down — keep the top of the obstructions in the picture';
    return '';
  }

  const compassText = (calibrated, manualOffset, absolute) => (!calibrated ? 'compass: NOT calibrated'
    : manualOffset !== null ? 'compass: calibrated ✓' : absolute ? 'compass: absolute' : 'compass: auto (check it!)');
  const rollDeg = basisR2 => Math.asin(Math.max(-1, Math.min(1, basisR2))) / D2R;
  function headingText(hdg, pitch, roll, compass, speed) {
    return 'Heading ' + hdg.toFixed(0) + '°  Pitch ' + pitch.toFixed(0) + '°  Roll ' + roll.toFixed(0) + '°<br>' + compass + '  ·  ' + speed.toFixed(0) + '°/s';
  }
  // The "what is this direction" line. tf is Scanner.typeFor() for the bin under the crosshair (or null); names is Tagger.NAMES.
  function typeText(tf, names) {
    if (!tf) return 'type: not enough data yet';
    if (tf.source === 'tag') return 'tagged: ' + names[tf.ty];
    return (tf.source === 'seg' ? 'camera AI: ' : 'looks like: ') + names[tf.best] + ' ' + Math.round(tf.conf * 100) + '%' + (tf.ty !== tf.best ? ' (too unsure, will save as solid)' : tf.unsure ? ' (unsure)' : '');
  }

  // Count the directions you tagged and the ones the suggester filled in (by type 0 solid, 1 deciduous, 2 evergreen). types[i] is typeFor(i) or null.
  function tagCounts(types) {
    let tagged = 0; const auto = [0, 0, 0];
    for (const t of types) { if (!t) continue; if (t.source === 'tag') tagged++; else auto[t.ty]++; }
    return { tagged, auto };
  }
  const tagInfoText = (c, taught, total) => 'Tagged by you: ' + c.tagged + ' directions · suggested: ' + c.auto[2] + ' evergreen, ' + c.auto[1]
    + ' deciduous, ' + c.auto[0] + ' solid · the suggester has learned from ' + taught + ' tag samples this session (' + total + ' in total).';
  const coverText = (cv, accepted, frames) => 'Seen ' + Math.round(cv.any * 100) + '% of the circle · solid ' + Math.round(cv.ok * 100)
    + '% · needs tilting up in ' + cv.up + ' bins · ' + accepted + '/' + frames + ' frames used';

  // The part of the 0-360 strip the camera sees: [{from, width}] in degrees (two pieces when it wraps through north).
  function viewSpans(hdg, W, fpx) {
    const hfov = 2 * Math.atan((W / 2) / fpx) / D2R, from = norm(hdg - hfov / 2), spans = [{ from, width: hfov }];
    if (from + hfov > 360) spans.push({ from: 0, width: from + hfov - 360 });
    return spans;
  }

  // The scan's result as a horizon: el from the scanner, types and confidences as the suggester would fill them (or what you tagged).
  const horizonFrom = (scan, existing) => ({ bin: scan.bin, el: scan.scanner.toHorizon(existing.el), ty: scan.scanner.toTypes(scan.clf, scan.auto, existing.ty),
    tq: scan.scanner.toConf(scan.clf, scan.auto, existing.tq) });
  const copyHorizon = h => { const o = { bin: h.bin, el: h.el.slice(), ty: h.ty.slice(), tq: h.tq.slice() }; if (h.photo) o.photo = Object.assign({}, h.photo); return o; };

  // A new site made from the scan: the planner's state with it added, selected and its horizon set.
  function withNewSite(cur, scan, newSite, photo) {
    const hz = horizonFrom(scan, { el: null, ty: null, tq: null }); if (photo) hz.photo = photo;
    cur.sites = (cur.sites || []).concat([{ id: newSite.id, name: newSite.name, lat: newSite.lat, lon: newSite.lon, horizon: hz }]);
    cur.activeSite = newSite.id; cur.lat = newSite.lat; cur.lon = newSite.lon; cur.horizon = copyHorizon(hz); cur.tagModel = scan.clf.toJSON();
    return cur;
  }
  // What the planner already holds for this bin size (el, ty, tq), or nulls when the bin size differs.
  function existingFor(cur, bin) {
    const h = cur.horizon, same = !!h && h.bin === bin;
    return { el: same ? h.el : null, ty: same && Array.isArray(h.ty) ? h.ty : null, tq: same && Array.isArray(h.tq) ? h.tq : null };
  }
  // The active site keeps its own copy of the profile, and of the position when the planner has one.
  function syncActiveSite(cur) {
    // Stryker disable next-line ArrayDeclaration: a stand-in element has no id, so it can never be the active site, exactly like an empty list
    const site = cur.activeSite && (cur.sites || []).find(s => s.id === cur.activeSite);
    if (!site) return;
    site.horizon = copyHorizon(cur.horizon);
    if (cur.lat != null) { site.lat = cur.lat; site.lon = cur.lon; }
  }
  // The scan replaces the working profile (and the active site's copy), keeping the old panorama picture if there is no new one.
  function withScan(cur, scan, photo) {
    const keepPhoto = photo || (cur.horizon && cur.horizon.photo) || null;
    cur.horizon = horizonFrom(scan, existingFor(cur, scan.bin));
    if (keepPhoto) cur.horizon.photo = keepPhoto;
    cur.tagModel = scan.clf.toJSON();
    if (scan.gps) { cur.lat = scan.gps.lat; cur.lon = scan.gps.lon; }
    syncActiveSite(cur);
    return cur;
  }
  // scan = { bin, scanner, clf, auto, gps: {lat, lon} | null }; newSite = {id, name, lat, lon} | undefined; photo = picture record | undefined.
  const mergeScan = (cur, scan, newSite, photo) => (newSite ? withNewSite(cur, scan, newSite, photo) : withScan(cur, scan, photo));

  const api = { DEFAULT_FOV, focalPx, hintFor, compassText, rollDeg, headingText, typeText, tagCounts, tagInfoText, coverText, viewSpans, mergeScan, copyHorizon };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ScanView = api;
})(globalThis);
