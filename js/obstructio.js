/* Wording and rules behind the obstruction page's import, export, panorama photo and saved-profile dialogs. No page access (see js/obstructions.js). */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const wrap360 = a => ((a % 360) + 360) % 360;

  function fromJson(txt) {
    const j = JSON.parse(txt); if (!Array.isArray(j.el)) throw new Error('no elevations');
    const hz = { bin: j.bin || 360 / j.el.length, el: j.el.map(Number) };
    // Stryker disable next-line MethodExpression: the copy of the types is never observed apart from the parsed text it came from
    if (Array.isArray(j.ty) && j.ty.length === hz.el.length && j.ty.every(v => v === 0 || v === 1 || v === 2)) hz.ty = j.ty.slice();
    if (Array.isArray(j.sb) && j.sb.length === hz.el.length && j.sb.every(v => isFinite(v) && v >= 0 && v <= 90)) hz.sb = j.sb.map((v, i) => Math.min(+v, hz.el[i]));
    return hz;
  }
  // Lines of azimuth,elevation (comma, space or semicolon separated) become a profile with the given bin width.
  function fromPoints(txt, bin, horizonFromPoints) {
    const pts = txt.split(/\r?\n/).map(l => l.split(/[,\s;]+/).map(Number)).filter(r => !isNaN(r[0]) && !isNaN(r[1])).map(r => ({ az: r[0], el: r[1] }));
    if (!pts.length) throw new Error('no points');
    return horizonFromPoints(pts, bin);
  }
  // A file chosen for import: JSON (as exported) or lines of azimuth,elevation. Returns a horizon or throws.
  function parseImport(txt, bin, horizonFromPoints) {
    const hz = /^\s*[{[]/.test(txt) ? fromJson(txt) : fromPoints(txt, bin, horizonFromPoints);
    if (!(hz.bin >= 1 && 360 % hz.bin === 0 && hz.el.length === 360 / hz.bin && hz.el.every(v => isFinite(v) && v >= 0 && v <= 90))) throw new Error('not a profile');
    return hz;
  }
  const exportJson = S => JSON.stringify({ lat: S.lat, lon: S.lon, bin: S.horizon.bin, el: S.horizon.el, ty: S.horizon.ty, sb: S.horizon.sb }, null, 1);

  // Panorama import dialog: the four controls as numbers (raw are their text values).
  const photoVals = raw => ({ span: clamp(+raw.span || 360, 10, 360), left: wrap360(+raw.left || 0), hz: +raw.hz / 100, sens: +raw.sens });
  const photoReadout = (bins, bin) => {
    const hi = Math.max(...bins.el), covN = bins.covered.filter(Boolean).length;
    return 'Covers ' + Math.round(covN * bin) + '° of azimuth · highest obstruction found ' + hi.toFixed(1) + '° · ' + bins.el.filter(e => e > 0).length + ' of ' + covN + ' bins obstructed';
  };
  // The azimuth at the panorama's left edge when pixel column x (of W, spanning `span` degrees) shows bearing b.
  const leftEdgeFor = (b, x, W, span) => wrap360(b - x / W * span).toFixed(1);
  const isHeic = file => /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  // What the photo's own metadata offers (location, compass heading); loc(lat, lon) gives the locator text.
  function exifHtml(ex, heic, loc) {
    let html = '';
    if (heic) html += 'HEIC photos cannot be read by most browsers. Export or AirDrop as JPEG (iPhone: Settings › Camera › Formats › Most Compatible, or choose "Most Compatible" when sharing). ';
    if (ex && (ex.lat !== null || ex.heading !== null)) {
      html += '<b>Photo metadata found:</b> ';
      if (ex.lat !== null) html += 'location ' + loc(ex.lat, ex.lon) + ' (' + ex.lat.toFixed(4) + ', ' + ex.lon.toFixed(4) + ') <button id="phUseLoc">Use as my location</button> ';
      if (ex.heading !== null) html += 'compass heading ' + ex.heading.toFixed(0) + '° ' + (ex.headingRef === 'M' ? '(magnetic, not true north)' : '(true)') +
        ' <button id="phUseHead">Use as azimuth at left edge</button> <span class="dim">(for a panorama it is unclear which point the heading refers to, so check against a landmark)</span>';
    } else if (!heic) html += 'No location or compass data in this photo, so set the azimuth by hand or with a landmark.';
    return html;
  }

  // Saved profiles dialog: the message above the table, or '' when the list can be shown.
  function profileHint(available, ready) {
    if (!available) return 'No backend is connected. Run the server (node server/server.js) and open the app from it to save profiles.';
    return ready ? '' : 'Not signed in to the backend. Use the ☁ button at the top.';
  }
  const PROFILE_SOURCES = { scan: '📱 live scan', photo: '📷 photo', manual: '✏️ manual' };
  // The table of saved profiles; fmtDate(isoString) formats the saved time.
  function profileTable(list, fmtDate) {
    if (!list.length) return '<tbody><tr><td class="empty" style="cursor:default">Nothing saved yet.</td></tr></tbody>';
    return '<thead><tr><th>Saved</th><th>Name</th><th>Source</th><th>Tallest</th><th></th></tr></thead><tbody>' +
      list.map(s => '<tr style="cursor:default"><td>' + fmtDate(s.createdAt) + '</td><td>' + esc(s.label) + '</td><td>' + (PROFILE_SOURCES[s.source] || esc(s.source)) + '</td><td>' + s.maxEl.toFixed(0) + '°</td>' +
        '<td><button data-load="' + s.id + '">Load</button> <button data-del="' + s.id + '">Delete</button></td></tr>').join('') + '</tbody>';
  }

  const api = { parseImport, exportJson, photoVals, photoReadout, leftEdgeFor, isHeic, exifHtml, profileHint, profileTable };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ObstructIO = api;
})(globalThis);   // globalThis is window in a browser
