// Tests for js/scanview.js: what the scanner page tells you and how a finished scan is merged into the planner's saved state.
// Run: node test/scanview-test.js
const SV = require('../js/scanview.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---- focal length ----
check('focal length: 69 degrees across a 4000 px long side', near(SV.focalPx(3000, 4000, 69), 2000 / Math.tan(34.5 * Math.PI / 180), 1e-9));
check('focal length: uses the longer side either way round, and 69 when the field is empty, zero or not a number', SV.focalPx(4000, 3000, 69) === SV.focalPx(3000, 4000, 69)
  && SV.focalPx(1000, 500, '') === SV.focalPx(1000, 500, 69) && SV.focalPx(1000, 500, 'x') === SV.focalPx(1000, 500, 69) && SV.focalPx(1000, 500, 0) === SV.focalPx(1000, 500, 69)
  && near(SV.focalPx(1000, 500, '90'), 500, 1e-9) && SV.focalPx(1000, 500, 60) > SV.focalPx(1000, 500, 90));
check('default field of view is 69', SV.DEFAULT_FOV === 69);

// ---- hint: first matching reason wins ----
const base = { calibrated: true, fovCal: false, fovText: '', paused: false, steady: true, needUp: 0, needDown: 0 };
const hint = o => SV.hintFor(Object.assign({}, base, o));
check('hint: not calibrated beats everything', /upright/.test(hint({ calibrated: false, fovCal: true, fovText: 'x', paused: true, steady: false, needUp: 5 })));
check('hint: measuring the field of view shows its own text, even when empty', hint({ fovCal: true, fovText: 'Pan left', paused: true }) === 'Pan left' && hint({ fovCal: true, fovText: '', paused: true }) === '');
check('hint: paused, then too fast', hint({ paused: true, steady: false }) === 'Paused' && /Slow down/.test(hint({ steady: false, needUp: 5 })));
check('hint: tilt up or down only above 0.1 degrees, up first', /Tilt up/.test(hint({ needUp: 0.2, needDown: 5 })) && /Tilt down/.test(hint({ needDown: 0.2 })) && hint({ needUp: 0.1, needDown: 0.1 }) === '' && hint({}) === '');

// ---- readouts ----
check('compass text: three calibrated states and one not', SV.compassText(false, null, true) === 'compass: NOT calibrated' && SV.compassText(true, 12, false) === 'compass: calibrated ✓'
  && SV.compassText(true, 0, false) === 'compass: calibrated ✓' && SV.compassText(true, null, true) === 'compass: absolute' && SV.compassText(true, null, false) === 'compass: auto (check it!)');
check('roll: from the camera basis, clamped', near(SV.rollDeg(0), 0, 1e-12) && near(SV.rollDeg(0.5), 30, 1e-9) && near(SV.rollDeg(-0.5), -30, 1e-9) && near(SV.rollDeg(2), 90, 1e-9) && near(SV.rollDeg(-2), -90, 1e-9));
check('heading text rounds to whole degrees', SV.headingText(359.6, 10.4, -3.5, 'compass: absolute', 12.5) === 'Heading 360°  Pitch 10°  Roll -4°<br>compass: absolute  ·  13°/s'
  || SV.headingText(359.6, 10.4, -3.5, 'compass: absolute', 12.5) === 'Heading 360°  Pitch 10°  Roll -3°<br>compass: absolute  ·  13°/s');
const NAMES = ['solid', 'deciduous', 'evergreen'];
check('type text for the camera AI: its own label, confidence, "unsure" when it is, and the fall-back to solid',
  SV.typeText({ source: 'seg', ty: 2, best: 2, conf: 0.92, unsure: false }, NAMES) === 'camera AI: evergreen 92%'
  && SV.typeText({ source: 'seg', ty: 2, best: 2, conf: 0.64, unsure: true }, NAMES) === 'camera AI: evergreen 64% (unsure)'
  && SV.typeText({ source: 'seg', ty: 0, best: 2, conf: 0.55, unsure: true }, NAMES) === 'camera AI: evergreen 55% (too unsure, will save as solid)'
  && SV.typeText({ source: 'auto', ty: 1, best: 1, conf: 0.9, unsure: true }, NAMES) === 'looks like: deciduous 90% (unsure)');
check('type text: nothing yet, tagged, confident suggestion, unsure suggestion', SV.typeText(null, NAMES) === 'type: not enough data yet' && SV.typeText({ source: 'tag', ty: 2 }, NAMES) === 'tagged: evergreen'
  && SV.typeText({ source: 'auto', ty: 1, best: 1, conf: 0.834 }, NAMES) === 'looks like: deciduous 83%' && SV.typeText({ source: 'auto', ty: 0, best: 2, conf: 0.5 }, NAMES) === 'looks like: evergreen 50% (too unsure, will save as solid)');
const c = SV.tagCounts([null, { source: 'tag', ty: 2 }, { source: 'auto', ty: 2 }, { source: 'auto', ty: 1 }, { source: 'auto', ty: 0 }, { source: 'auto', ty: 0 }, null]);
check('tag counts: yours are not counted again as suggestions', c.tagged === 1 && c.auto.join() === '2,1,1' && SV.tagCounts([]).tagged === 0);
check('tag text', SV.tagInfoText(c, 4, 20) === 'Tagged by you: 1 directions · suggested: 1 evergreen, 1 deciduous, 2 solid · the suggester has learned from 4 tag samples this session (20 in total).');
check('coverage text', SV.coverText({ any: 0.456, ok: 0.2, up: 3 }, 7, 9) === 'Seen 46% of the circle · solid 20% · needs tilting up in 3 bins · 7/9 frames used');

// ---- what the camera sees on the 0-360 strip ----
const fpx = 500 / Math.tan(30 * Math.PI / 180);   // a 60 degree wide view for W = 1000
const one = SV.viewSpans(180, 1000, fpx), wrap = SV.viewSpans(10, 1000, fpx), wrapEast = SV.viewSpans(350, 1000, fpx), edge = SV.viewSpans(330, 1000, fpx), neg = SV.viewSpans(-20, 1000, fpx);
check('view span: 60 degrees centred on the heading', one.length === 1 && near(one[0].from, 150, 1e-9) && near(one[0].width, 60, 1e-9));
check('view span: wraps through north in two pieces', wrap.length === 2 && near(wrap[0].from, 340, 1e-9) && near(wrap[1].from, 0, 1e-12) && near(wrap[1].width, 40, 1e-9)
  && near(wrapEast[0].from, 320, 1e-9) && near(wrapEast[1].width, 20, 1e-9) && near(neg[0].from, 310, 1e-9) && neg.length === 2);
check('view span: ending exactly on 360 does not wrap', edge.length === 1);

// ---- merging a scan into the planner ----
const mkScanner = () => ({ calls: [], toHorizon(e) { this.calls.push(['el', e]); return [1, 2, 3]; }, toTypes(clf, auto, e) { this.calls.push(['ty', auto, e]); return [0, 1, 2]; }, toConf(clf, auto, e) { this.calls.push(['tq', auto, e]); return [0.5, 0.6, 0.7]; } });
const clf = { toJSON: () => ({ model: 1 }) };
const scan = (over, sc) => Object.assign({ bin: 10, scanner: sc || mkScanner(), clf, auto: true, gps: null }, over);
{
  const sc = mkScanner(), cur = { lat: 1, lon: 2, horizon: { bin: 10, el: [9, 9, 9], ty: [2, 2, 2], tq: [1, 1, 1], photo: { id: 'old' } } }, r = SV.mergeScan(cur, scan({}, sc), undefined, undefined);
  check('merge: same bin passes the existing elevations, types and confidences to the scanner', JSON.stringify(sc.calls) === JSON.stringify([['el', [9, 9, 9]], ['ty', true, [2, 2, 2]], ['tq', true, [1, 1, 1]]]));
  check('merge: the horizon is the scanner\'s, the old picture is kept, the tag model is saved, position untouched', JSON.stringify(r.horizon) === JSON.stringify({ bin: 10, el: [1, 2, 3], ty: [0, 1, 2], tq: [0.5, 0.6, 0.7], photo: { id: 'old' } })
    && JSON.stringify(r.tagModel) === '{"model":1}' && r.lat === 1 && r.lon === 2);
}
{
  const sc = mkScanner(), cur = { horizon: { bin: 5, el: [9], ty: [2], tq: [1] } }; SV.mergeScan(cur, scan({ auto: false }, sc));
  check('merge: a different bin starts from nothing', JSON.stringify(sc.calls) === JSON.stringify([['el', null], ['ty', false, null], ['tq', false, null]]));
  const sc2 = mkScanner(); SV.mergeScan({ horizon: { bin: 10, el: [9], ty: 'bad', tq: null } }, scan({}, sc2));
  check('merge: types that are not an array are ignored', JSON.stringify(sc2.calls) === JSON.stringify([['el', [9]], ['ty', true, null], ['tq', true, null]]));
  const sc3 = mkScanner(); SV.mergeScan({}, scan({}, sc3)); check('merge: works on an empty planner state', sc3.calls[0][1] === null && sc3.calls[1][2] === null && sc3.calls[2][2] === null);
}
{
  const r = SV.mergeScan({ horizon: { bin: 10, el: [], photo: { id: 'old' } } }, scan({}), undefined, { id: 'new' }), none = SV.mergeScan({ horizon: { bin: 10, el: [] } }, scan({}));
  check('merge: a new picture replaces the old; with neither there is no photo key', r.horizon.photo.id === 'new' && !('photo' in none.horizon));
  const g = SV.mergeScan({ lat: 1, lon: 2 }, scan({ gps: { lat: 51.5, lon: -0.1 } })), ng = SV.mergeScan({ lat: 1, lon: 2 }, scan({ gps: null }));
  check('merge: a GPS fix sets the position, no fix leaves it', g.lat === 51.5 && g.lon === -0.1 && ng.lat === 1 && ng.lon === 2);
  const withSite = SV.mergeScan({ activeSite: 's1', lat: 3, lon: 4, sites: [{ id: 's0', horizon: 'x' }, { id: 's1', lat: 0, lon: 0, horizon: 'old' }], horizon: { bin: 10, el: [], photo: { id: 'p' } } }, scan({}));
  const s1 = withSite.sites[1], s0 = withSite.sites[0];
  check('merge: the active site gets its own copy of the horizon and the position; others are left alone', s1.horizon !== withSite.horizon && JSON.stringify(s1.horizon) === JSON.stringify(withSite.horizon) && s1.horizon.photo !== withSite.horizon.photo && s1.horizon.ty !== withSite.horizon.ty && s1.horizon.tq !== withSite.horizon.tq && s1.horizon.el !== withSite.horizon.el
    && s1.lat === 3 && s1.lon === 4 && s0.horizon === 'x');
  const noPos = SV.mergeScan({ activeSite: 's1', sites: [{ id: 's1', lat: 7, lon: 8, horizon: 'old' }], horizon: { bin: 10, el: [] } }, scan({}));
  check('merge: a site keeps its position when the planner has none', noPos.sites[0].lat === 7 && noPos.sites[0].lon === 8 && Array.isArray(noPos.sites[0].horizon.el));
  const gone = SV.mergeScan({ activeSite: 'zz', sites: [{ id: 's1', horizon: 'old' }], horizon: { bin: 10, el: [] } }, scan({}));
  check('merge: an active site that no longer exists is ignored', gone.sites[0].horizon === 'old' && SV.mergeScan({ activeSite: 'zz' }, scan({})).horizon.bin === 10);
}
{
  const cur = { sites: [{ id: 'a' }], horizon: { bin: 10, el: [7] } }, r = SV.mergeScan(cur, scan({ gps: { lat: 9, lon: 9 } }), { id: 'n', name: 'Garden', lat: 52, lon: -1 }, { id: 'pic' });
  check('new site: added, selected, position and profile copied, GPS not used', r.sites.length === 2 && r.sites[1].id === 'n' && r.sites[1].name === 'Garden' && r.activeSite === 'n' && r.lat === 52 && r.lon === -1);
  check('new site: starts from nothing (not the old horizon), with the picture and a separate copy for the working profile', JSON.stringify(r.horizon) === JSON.stringify({ bin: 10, el: [1, 2, 3], ty: [0, 1, 2], tq: [0.5, 0.6, 0.7], photo: { id: 'pic' } })
    && r.horizon !== r.sites[1].horizon && r.horizon.el !== r.sites[1].horizon.el && r.horizon.ty !== r.sites[1].horizon.ty && r.horizon.tq !== r.sites[1].horizon.tq && r.horizon.photo !== r.sites[1].horizon.photo && JSON.stringify(r.tagModel) === '{"model":1}');
  const sc = mkScanner(); const r2 = SV.mergeScan({}, scan({}, sc), { id: 'n', name: 'G', lat: 1, lon: 2 });
  check('new site: no photo key without a picture, and a planner with no sites gets one', !('photo' in r2.horizon) && !('photo' in r2.sites[0].horizon) && r2.sites.length === 1 && sc.calls[0][1] === null && sc.calls[1][2] === null && sc.calls[2][2] === null);
}
process.exit(fails ? 1 : 0);
