// The planner's saved settings and small decisions around them: js/appstate.js. Run: node test/appstate-test.js
const AS = require('../js/appstate.js'), M = require('../js/model.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };

// ---- saved settings ----
const d = AS.defaults();
check('defaults: JT65A comparison, UTC, 14 days, no sites', d.link.mode === 'jt65a' && d.tz === 'utc' && d.days === 14 && d.sites.length === 0 && d.dxSel === -1);
check('defaults: every field', JSON.stringify(Object.assign({}, d, { horizon: null })) === JSON.stringify({ lat: 52, lon: -1, freq: 144, minEl: 0, margin: 1, sunKeep: 15, days: 14, tz: 'utc', horizon: null, stations: [], dxSel: -1, dxMinEl: 0, brush: 10,
  sites: [], activeSite: null, beam: 0, faraday: false, ants: {}, link: { mode: 'jt65a', partner: 'base', bw: 50, snr: 3, pGain: 30, pPw: 500 }, startDate: '', maxLoss: 3, season: 'auto', lossTable: {}, tagModel: null }));
check('defaults are fresh objects each time', AS.defaults().link !== d.link && AS.defaults().horizon !== d.horizon);
check('fromSaved(null) is the defaults', JSON.stringify(AS.fromSaved(null)) === JSON.stringify(AS.defaults()));
check('fromSaved fills in what an old save lacks', AS.fromSaved({ lat: 40 }).lat === 40 && AS.fromSaved({ lat: 40 }).days === 14);
check('fromSaved moves a never-chosen CW comparison to JT65A', AS.fromSaved({ link: { mode: 'cw' } }).link.mode === 'jt65a');
check('fromSaved keeps CW when you chose it', AS.fromSaved({ link: { mode: 'cw', chosen: true } }).link.mode === 'cw');
check('fromSaved leaves other modes alone', AS.fromSaved({ link: { mode: 'q65-60b' } }).link.mode === 'q65-60b');
check('linkOf fills in missing fields without changing the saved object', (() => { const S = { link: { mode: 'cw' } }, l = AS.linkOf(S); return l.mode === 'cw' && l.bw === 50 && l.pPw === 500 && S.link.bw === undefined; })());
check('modeOf: custom uses the entered bandwidth and SNR, otherwise the listed mode', (() => { const ms = [{ id: 'a', bw: 1 }, { id: 'b', bw: 2 }], c = AS.modeOf({ mode: 'custom', bw: 7, snr: -3 }, ms);
  return c.name === 'Custom' && c.bw === 7 && c.snr === -3 && AS.modeOf({ mode: 'b', bw: 7 }, ms) === ms[1] && AS.modeOf({ mode: 'x' }, ms) === undefined; })());
check('linkOf with no link settings is the defaults', AS.linkOf({}).partner === 'base' && AS.linkOf({}).snr === 3);

// ---- the active site follows the working profile ----
const S1 = AS.defaults(); S1.sites = [{ id: 'a', name: 'A', lat: 1, lon: 2, horizon: M.makeHorizon(5, 0) }]; S1.activeSite = 'a'; S1.lat = 50; S1.lon = 7; S1.horizon.el[3] = 12;
AS.syncSite(S1);
check('syncSite copies location and a separate copy of the profile into the active site', S1.sites[0].lat === 50 && S1.sites[0].lon === 7 && S1.sites[0].horizon.el[3] === 12 && S1.sites[0].horizon !== S1.horizon);
const S2 = AS.defaults(); S2.lat = 9; S2.sites = [{ id: 'a', name: 'A', lat: 1, lon: 2, horizon: M.makeHorizon(5, 0) }];
AS.syncSite(S2);
check('syncSite does nothing without an active site, or when it is missing', S2.sites[0].lat === 1 && (S2.activeSite = 'zz', AS.syncSite(S2), S2.sites[0].lat === 1));
check('syncSite copes with no sites list', (() => { const S = { activeSite: 'a' }; AS.syncSite(S); return true; })());

const me = AS.meFor({ margin: 2, minEl: 3, maxLoss: 4, beam: 0, season: 'auto', lossTable: { x: 1 }, altM: 500 }, 51, -1, 'H');
check('meFor carries the settings the model needs', me.lat === 51 && me.lon === -1 && me.horizon === 'H' && me.margin === 2 && me.minEl === 3 && me.maxLoss === 4 && me.beam === 0 && me.season === 'auto' && me.lossTable.x === 1 && me.altKm === 0.5);
check('meFor: no altitude is 0 km and no beam is 0', AS.meFor({}, 0, 0, null).altKm === 0 && AS.meFor({}, 0, 0, null).beam === 0);

// ---- time ----
const t = Date.UTC(2026, 11, 12, 13, 45, 30);
check('UTC: day start, time and date', AS.time.dayStart(t, 'utc') === Date.UTC(2026, 11, 12) && AS.time.hhmm(t, 'utc') === '13:45' && AS.time.date(t, 'utc') === 'Sat 12 Dec');
check('every weekday and month name', (() => { const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], mons = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return days.every((n, i) => AS.time.date(Date.UTC(2026, 11, 13 + i, 12), 'utc').startsWith(n + ' ')) && mons.every((n, i) => AS.time.date(Date.UTC(2026, i, 5, 12), 'utc') === ['Mon', 'Thu', 'Thu', 'Sun', 'Tue', 'Fri', 'Sun', 'Wed', 'Sat', 'Mon', 'Thu', 'Sat'][i] + ' 5 ' + n); })());
check('labels', AS.time.label('utc') === 'UTC' && AS.time.label('local') === 'local');
check('local time offset is the browser one (and zero for UTC)', AS.time.offset('utc') === 0 && AS.time.offset('local') === -new Date().getTimezoneOffset() * 60000);
// a fixed zone without daylight saving, 5 h 30 min ahead of UTC, so local and UTC times differ
process.env.TZ = 'Asia/Kolkata';
check('local zone: offset, day start at local midnight, time and date', AS.time.offset('local') === 19800000 && AS.time.dayStart(t, 'local') === Date.UTC(2026, 11, 11, 18, 30) && AS.time.dayStart(Date.UTC(2026, 11, 12, 20), 'local') === Date.UTC(2026, 11, 12, 18, 30)
  && AS.time.hhmm(t, 'local') === '19:15' && AS.time.date(Date.UTC(2026, 11, 12, 20), 'local') === 'Sun 13 Dec' && AS.time.date(Date.UTC(2026, 11, 12, 20), 'utc') === 'Sat 12 Dec');
check('local zone: a typed day starts at local midnight and is shown the same way', AS.time.parseDay('2026-12-13', 'local') === Date.UTC(2026, 11, 12, 18, 30) && AS.time.isoDate(Date.UTC(2026, 11, 12, 20), 'local') === '2026-12-13' && AS.time.isoDate(Date.UTC(2026, 11, 12, 20), 'utc') === '2026-12-12');
check('local zone: dateYear rolls the year at local midnight', AS.time.dateYear(Date.UTC(2026, 11, 31, 20), 'local') === 'Fri 1 Jan 2027' && AS.time.dateYear(Date.UTC(2026, 11, 31, 20), 'utc') === 'Thu 31 Dec 2026');
process.env.TZ = 'UTC';
check('time of day is zero padded', AS.time.hhmm(Date.UTC(2026, 0, 1, 3, 5), 'utc') === '03:05');
check('dateYear: the date with its year, in the chosen zone', AS.time.dateYear(Date.UTC(2027, 2, 20, 12), 'utc') === 'Sat 20 Mar 2027' && AS.time.dateYear(Date.UTC(2026, 11, 31, 23), 'utc') === 'Thu 31 Dec 2026');
check('isoDate: zero padded year-month-day', AS.time.isoDate(Date.UTC(2026, 0, 5, 23, 59), 'utc') === '2026-01-05' && AS.time.isoDate(Date.UTC(2026, 11, 31), 'utc') === '2026-12-31');
check('parseDay: a real day gives its start, anything else gives nothing', AS.time.parseDay('2027-03-04', 'utc') === Date.UTC(2027, 2, 4)
  && ['', undefined, null, '2027-3-4', '2027-02-30', '2027-13-01', 'x2027-03-04', '2027-03-04x', '2027-03-04 '].every(s => AS.time.parseDay(s, 'utc') === undefined));
{
  const now = Date.UTC(2026, 11, 15, 13), today = Date.UTC(2026, 11, 15), start = startDate => AS.time.startFor({ tz: 'utc', startDate }, now);
  check('startFor: no date, a bad date or a past date starts today', start('') === today && start(undefined) === today && start('nonsense') === today && start('2026-12-14') === today && start('2020-01-01') === today);
  check('startFor: today and a future day start on that day', start('2026-12-15') === today && start('2027-06-01') === Date.UTC(2027, 5, 1));
  check('startFor: limited to ten years ahead', start('2060-01-01') === today + AS.MAX_AHEAD * AS.DAY && start('2036-12-12') === Date.UTC(2036, 11, 12) && start('2036-12-13') === today + AS.MAX_AHEAD * AS.DAY);
}
check('clamp', AS.clamp(5, 0, 3) === 3 && AS.clamp(-1, 0, 3) === 0 && AS.clamp(2, 0, 3) === 2);

// ---- DX stations ----
const S3 = AS.defaults();
check('no station selected', AS.stations.selected(S3) === null);
AS.stations.add(S3, 'dl1abc', { lat: 50, lon: 8 }, 'manual'); AS.stations.add(S3, 'g3xyz', { lat: 51, lon: -1 }, 'qrz'); AS.stations.add(S3, 'f1zzz', { lat: 48, lon: 2 }, 'manual');
check('adding selects the new station, names in capitals, source kept', S3.dxSel === 2 && S3.stations[0].name === 'DL1ABC' && S3.stations[1].src === 'qrz' && AS.stations.selected(S3).name === 'F1ZZZ');
AS.stations.toggle(S3, 2); check('toggle deselects the selected one', S3.dxSel === -1);
AS.stations.toggle(S3, 1); check('toggle selects another', S3.dxSel === 1);
AS.stations.remove(S3, 0); check('removing one before the selection keeps the same station selected', S3.dxSel === 0 && AS.stations.selected(S3).name === 'G3XYZ');
AS.stations.remove(S3, 0); check('removing the selected one deselects', S3.dxSel === -1 && S3.stations.length === 1);
S3.dxSel = 0; AS.stations.remove(S3, 0); check('removing the last one leaves none', S3.stations.length === 0 && S3.dxSel === -1);
const S4 = AS.defaults(); AS.stations.add(S4, 'a', { lat: 0, lon: 0 }, 'manual'); AS.stations.add(S4, 'b', { lat: 0, lon: 0 }, 'manual'); S4.dxSel = 0; AS.stations.remove(S4, 1);
check('removing one after the selection leaves the selection', S4.dxSel === 0);
check('selection out of range is no station', (() => { const S = AS.defaults(); S.dxSel = 3; return AS.stations.selected(S) === null; })());

// ---- sites ----
const S5 = AS.defaults(); S5.lat = 53; S5.lon = -2; S5.horizon.el[0] = 9;
AS.sites.add(S5, 'x'.repeat(80), 'id1');
check('add stores a copy under a name cut to 60 characters and makes it active', S5.sites.length === 1 && S5.sites[0].name.length === 60 && S5.activeSite === 'id1' && S5.sites[0].lat === 53 && S5.sites[0].horizon.el[0] === 9 && S5.sites[0].horizon !== S5.horizon);
S5.lat = 10; S5.horizon.el[0] = 0;
check('use switches to a stored site and copies its profile', AS.sites.use(S5, 'id1') && S5.lat === 53 && S5.lon === -2 && S5.horizon.el[0] === 9 && S5.horizon !== S5.sites[0].horizon);
check('use of an unknown site changes nothing and says so', (() => { S5.lat = 11; const ok = AS.sites.use(S5, 'nope'); return !ok && S5.lat === 11 && S5.activeSite === 'id1'; })());
check('use of "" goes back to the working profile', AS.sites.use(S5, '') && S5.activeSite === null);
AS.sites.add(S5, 'two', 'id2'); AS.sites.remove(S5, 'id1');
check('remove keeps the active site when another is deleted', S5.sites.length === 1 && S5.sites[0].id === 'id2' && S5.activeSite === 'id2');
AS.sites.remove(S5, 'id2'); check('remove of the active site makes the working profile active', S5.sites.length === 0 && S5.activeSite === null);

// ---- cleaning typed values ----
const c = AS.clean;
check('num ignores NaN', c.num(3) === 3 && c.num(NaN) === undefined && c.num(0) === 0);
check('altitude: empty is 0, clamped to -400..6000', c.altitude(NaN) === 0 && c.altitude(250) === 250 && c.altitude(9000) === 6000 && c.altitude(-900) === -400);
check('roughness: empty or negative is 0', c.roughness(NaN) === 0 && c.roughness(-1) === 0 && c.roughness(0.2) === 0.2);
check('latitude and longitude limits', c.latitude(90) === 90 && c.latitude(-90.1) === undefined && c.latitude(NaN) === undefined && c.longitude(180) === 180 && c.longitude(181) === undefined && c.longitude(NaN) === undefined);
check('field: empty clears; negatives only when allowed', c.field(NaN) === undefined && c.field(-3) === -3 && c.field(-3, true) === undefined && c.field(0, true) === 0 && c.field(4, true) === 4);
check('ionosphere message: error text, sign-in, or plain', AS.ionMsg({ json: { error: 'busy' } }) === 'Could not get ionosphere data: busy.' && AS.ionMsg({ status: 401 }) === 'Could not get ionosphere data: sign in to the backend first.' && AS.ionMsg({ status: 500, json: {} }) === 'Could not get ionosphere data.');

// ---- settings fields, band, beam, dish and Handbook station (moved out of app.js) ----
{
  const S = AS.defaults(); S.lat = 51.523456; S.lon = -0.123456; S.wx = { rain: 5, cloud: 0, rainH: 3.5 }; S.altM = 120; S.ground = 'wet'; S.roughM = 0.2; S.beam = 12;
  const f = Object.fromEntries(AS.fieldValues(S));
  check('fieldValues: every planner field and its value', JSON.stringify(AS.fieldValues(S).map(x => x[0])) === JSON.stringify(['loc', 'lat', 'lon', 'band', 'minEl', 'margin', 'sunKeep', 'beam', 'altM', 'ground', 'roughM', 'wxRain', 'wxCloud', 'wxRainH', 'maxLoss', 'season', 'days', 'tz', 'dxMinEl']));
  check('fieldValues: locator, lat/lon to 4 places, settings as stored', f.loc === M.latLonToLoc(S.lat, S.lon) && f.lat === 51.5235 && f.lon === -0.1235 && f.band === 144 && f.minEl === 0 && f.margin === 1 && f.sunKeep === 15
    && f.beam === 12 && f.altM === 120 && f.ground === 'wet' && f.roughM === 0.2 && f.wxRain === 5 && f.wxCloud === '' && f.wxRainH === 3.5 && f.maxLoss === 3 && f.season === 'auto' && f.days === 14 && f.tz === 'utc' && f.dxMinEl === 0);
  const e = Object.fromEntries(AS.fieldValues(AS.defaults()));
  check('fieldValues: empty optional fields are empty, no beam is 0', e.beam === 0 && e.altM === '' && e.ground === '' && e.roughM === '' && e.wxRain === '' && e.wxCloud === '' && e.wxRainH === '');
}
{
  const S = AS.defaults(), keep = (f, b) => f + b / 10; S.ants = { 432: { beam: 20 } }; S.sunKeepUser = true;
  AS.setBand(S, 432, keep);
  check('setBand: the band, its saved beamwidth, keep-out back to its default', S.freq === 432 && S.beam === 20 && S.sunKeepUser === false && S.sunKeep === 434);
  AS.setBand(S, 1296, keep); check('setBand: a band with no antenna saved has no beamwidth', S.beam === 0 && S.sunKeep === 1296);
}
{
  const S = { freq: 432 }; const a = AS.antFor(S);
  check('antFor: creates this band\'s settings once and returns the same object', S.ants[432] === a && AS.antFor(S) === a && Object.keys(a).length === 0);
  const S2 = { freq: 50, ants: { 50: { gain: 9 } } }; check('antFor: returns saved settings', AS.antFor(S2).gain === 9);
  const keep = (f, b) => f + b; const B = { freq: 144, ants: {}, sunKeep: 3, sunKeepUser: false };
  AS.setBeam(B, 7, keep); check('setBeam: stored for the band, keep-out follows', B.beam === 7 && B.ants[144].beam === 7 && B.sunKeep === 151);
  B.sunKeepUser = true; AS.setBeam(B, 9, keep); check('setBeam: your own keep-out is kept', B.beam === 9 && B.ants[144].beam === 9 && B.sunKeep === 151);
  const D = { freq: 1296, ants: {} }; AS.setDish(D, 3, { beam: 5.4, gain: 30 });
  check('setDish: beamwidth, dish size and gain', D.beam === 5.4 && JSON.stringify(D.ants[1296]) === '{"beam":5.4,"dish":3,"gain":30}');
}
{
  const S = AS.defaults(); AS.stations.add(S, 'a', { lat: 1, lon: 1 }, 'manual'); AS.stations.add(S, 'b', { lat: 2, lon: 2 }, 'manual');
  check('stations.click: nothing hit changes nothing', AS.stations.click(S, null, null) === false && S.stations.length === 2 && S.dxSel === 1);
  check('stations.click: a row toggles it (index 0 counts)', AS.stations.click(S, null, 0) === true && S.dxSel === 0);
  check('stations.click: the delete button wins over its row', AS.stations.click(S, 0, 0) === true && S.stations.length === 1 && S.stations[0].name === 'B' && S.dxSel === -1);
}

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All appstate tests passed');
