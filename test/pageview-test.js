// The planner page's wording and tables, and the link-budget card: js/planpage.js, js/linkchips.js, js/linkview.js. Run: node test/pageview-test.js
const PG = require('../js/planpage.js'), LV = require('../js/linkview.js'), LCH = require('../js/linkchips.js'), M = require('../js/model.js'), Link = require('../js/link.js'), AS = require('../js/appstate.js');
const FX = require('./fixtures.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const has = (s, ...parts) => parts.every(p => s.includes(p));

const S = AS.defaults(); S.lat = 51.5; S.lon = -0.7; S.freq = 432; S.horizon.el[10] = 20;
const start = Date.UTC(2026, 11, 20), me = AS.meFor(S, S.lat, S.lon, S.horizon);
const dxs = { name: 'DL1ABC', lat: 50, lon: 9 };
const samples = M.analyze({ start, days: 3, stepMin: 2, me, dx: { lat: dxs.lat, lon: dxs.lon, minEl: 0 }, freq: 432, sunKeep: 15 });
const passes = M.windows(samples, 2, s => s.state === 3, 432, me), mutuals = M.windows(samples, 2, s => s.mutual, 432, me);
const f = { fmtD: t => AS.time.date(t, 'utc'), fmtT: t => AS.time.hhmm(t, 'utc'), tzLabel: 'UTC' };

// ---- tables ----
check('windows table: header, day separators, one row per window', passes.length > 0 && (() => { const h = PG.windowsTable(passes, false, f); return has(h, '<th>UTC start</th>', 'class="daysep"', 'colspan="11"', 'data-t="' + passes[0].peakT + '"') && !h.includes('DX peak el') && h.split('<tr data-t=').length - 1 === passes.length; })());
check('mutual table has the DX column and 12 columns', mutuals.length > 0 && has(PG.windowsTable(mutuals, true, f), 'DX peak el', 'colspan="12"'));
check('empty tables say why', has(PG.windowsTable([], false, f), 'No usable windows', 'obstruction profile') && has(PG.windowsTable([], true, f), 'No mutual windows'));
check('row shows grade chip, noise, loss, Doppler and path loss', (() => { const h = PG.windowsTable([Object.assign({}, passes[0], { maxLoss: 2.5, grade: 1, plDb: -0.4 })], false, f); return has(h, 'chip g1">ok', '≤ 2.5 dB', '-0.4 dB', ' Hz → ') && has(PG.windowsTable([Object.assign({}, passes[0], { maxLoss: 0, plDb: 0.2 })], false, f), '<td>–</td>', '+0.2 dB'); })());
const day2 = PG.windowsTable([passes[0], Object.assign({}, passes[0], { t0: passes[0].t0 + 600000 })], false, f);
check('rows on the same day share one separator', day2.split('daysep').length - 1 === 1);

// ---- now cards ----
const s = samples[300], grid = PG.nowGrid(s, dxs, S, 123, 0.5);
check('now grid: elevation, obstruction, sky temp, sun, Doppler, path loss, declination, DX', has(grid, 'Moon elevation', 'Obstruction there', 'Sky temp at Moon', 'Sun separation', 'Doppler (2-way)', '+123 Hz', 'Path loss', 'Declination', 'illuminated 50%', 'Moon at DL1ABC'));
check('now grid without a station has no DX card; names are escaped', !PG.nowGrid(s, null, S, 0, 0).includes('Moon at') && PG.nowGrid(s, { name: '<b>' }, S, 0, 0).includes('Moon at &lt;b&gt;'));
check('path loss card is signed', has(PG.nowGrid(Object.assign({}, s, { d: 384400 }), null, S, 0, 0), '+0.0 dB') && has(PG.nowGrid(Object.assign({}, s, { d: 350000 }), null, S, 0, 0), '-1.6 dB'));

// ---- hints ----
{
  const D = { minEl: 0, margin: 1, maxLoss: 3, season: 'auto' }, S0 = { minEl: 0, margin: 1, sunKeep: 15, sunKeepUser: false, maxLoss: 3, season: 'auto' };
  const n0 = PG.rulesNote(S0, D);
  check('rules note: untouched settings say they are sensible starting values and leave them', has(n0, 'Sensible starting values are already set', 'minimum elevation 0°', 'margin 1°', 'Sun keep-out 15°', 'foliage limit 3 dB', 'season by date', 'leave them as they are') && !n0.includes('You have changed'));
  const n1 = PG.rulesNote(Object.assign({}, S0, { minEl: 5, maxLoss: 6 }), D);
  check('rules note: lists what was changed', has(n1, 'You have changed: minimum elevation, foliage loss limit.') && !n1.includes('leave them'));
  check('rules note: each setting is noticed', [['margin', 2, 'clearance margin'], ['sunKeepUser', true, 'Sun keep-out'], ['season', 'leaf', 'foliage season']].every(([k, v, name]) => has(PG.rulesNote(Object.assign({}, S0, { [k]: v }), D), 'You have changed: ' + name + '.')));
  check('rules note: a Sun keep-out that follows the band is not a change, and its current value is shown', has(PG.rulesNote(Object.assign({}, S0, { sunKeep: 17 }), D), 'Sun keep-out 17°', 'leave them'));
  check('rules note: all four changed plus keep-out are listed in order', has(PG.rulesNote({ minEl: 1, margin: 2, maxLoss: 4, season: 'bare', sunKeep: 9, sunKeepUser: true }, D), 'You have changed: minimum elevation, clearance margin, foliage loss limit, foliage season, Sun keep-out.'));
}
check('beam hint with and without a beam', has(PG.beamHint({ freq: 144, beam: 10 }), 'averaged over a 10° beam', 'about 49°') && has(PG.beamHint({ freq: 1296, beam: 0 }), 'No beam averaging', 'about 5°'));
check('antenna hint names the typical station; nearest band is flagged; dish note', has(PG.antHint({ freq: 432 }, {}), 'Typical station on 432 MHz', 'see Data & sources') && has(PG.antHint({ freq: 1000 }, {}), 'No published typical station found for 1000 MHz', 'nearest is 902 MHz') && has(PG.antHint({ freq: 400 }, {}), 'Typical station on 432 MHz') && has(PG.antHint({ freq: 432 }, { dish: 3 }), 'set from the dish size'));
check('W5LUA bands say so', Object.keys(Link.BASE).some(b => Link.BASE[b].src === 'w5lua' && PG.antHint({ freq: +b }, {}).includes('W5LUA')));
check('dish settings: wide beams round to degrees, narrow keep two decimals, capped at 90', PG.dishSettings(3, 144).beam === Math.round(70 * 299.792458 / 144 / 3) && PG.dishSettings(3, 10368).beam === +(70 * 299.792458 / 10368 / 3).toFixed(2) && PG.dishSettings(0.1, 144).beam === 90 && PG.dishSettings(3, 432).gain === +Link.dishGainDb(3, 432).toFixed(1));

// ---- legends, lists, summary ----
check('legends: the DX entries only with a station', has(PG.legend.timeline(true), 'DX can see Moon', 'mutual') && !PG.legend.timeline(false).includes('mutual') && has(PG.legend.timeline(false), 'usable · good sky', 'blocked by obstructions', 'foliage') && has(PG.legend.sky(), 'galactic plane', 'Moon track', 'solid'));
S.sites = [{ id: 's1', name: 'Garden <1>', lat: 51.5, lon: -0.7, horizon: S.horizon }]; S.stations = [{ name: 'DL1ABC', lat: 50, lon: 9 }]; S.dxSel = 0;
check('site options and DX list are escaped and marked', has(PG.siteOptions(S), 'Working profile', 'value="s1"', 'Garden &lt;1&gt;', 'IO91') && has(PG.dxListHtml(S), 'class="sel"', 'DL1ABC', 'data-del="0"') && PG.dxListHtml({ stations: [], dxSel: -1 }).includes('No stations yet'));
check('observation summary, with and without an active site', has(PG.obsSummary(S), 'highest obstruction 20°', 'average 0.3°') && !PG.obsSummary(S).includes('Garden') && PG.obsSummary(Object.assign({}, S, { activeSite: 's1' })).startsWith('Garden <1>: '));
check('sky readout: az/el, horizon, sky temperature, optional feature', has(PG.skyReadout(S, 120, 30, 100, false), 'az 120°  el 30°', 'horizon', ' K (', '×)') && !PG.skyReadout(S, 120, 30, 100, false).includes('·  ·'));
check('sky readout names a feature close to the pointer', (() => { const PV = require('../js/planview.js'), pos = PV.featurePositions(S.lat, 100)[0]; return PG.skyReadout(S, pos.az, pos.el, 100, true).includes(pos.f.name); })());

// ---- QRZ ----
check('callsigns: plausible ones only', ['G3XYZ', 'DL1ABC', 'VK2/G3XYZ', 'G3XYZ/P'].every(PG.looksLikeCall) && ['', 'ab', 'JO22', 'hello', '1234', 'x'.repeat(30)].filter(x => x !== 'JO22').every(x => !PG.looksLikeCall(x)));
const qz = j => PG.qrzResult(Object.assign({ ok: true }, { json: j }));
check('QRZ answers: not set up, failure, no position', (() => {
  const a = PG.qrzResult({ status: 503 }), b = PG.qrzResult({ ok: false, json: { error: 'bad key' } }), b2 = PG.qrzResult({ ok: false }), c = qz({ lat: null, lon: null, grid: 'zz' });
  return a.pos === null && has(a.text, 'not set up') && b.text === 'bad key' && b.cls === 'err' && b2.text === 'QRZ lookup failed' && c.pos === null && has(c.text, 'no usable location');
})());
check('QRZ answers: an exact position, and an approximate one that is flagged', (() => {
  const d = qz({ call: 'G3XYZ', name: 'Pat', lat: 51.5, lon: -0.7, geoloc: 'user' }), e = qz({ call: 'G3XYZ', lat: null, lon: null, grid: 'JO22', geoloc: 'dxcc' });
  return d.pos.lat === 51.5 && has(d.text, 'QRZ: G3XYZ (Pat)', 'location source: user') && d.cls === '' && !d.text.includes('APPROXIMATE') && e.pos && e.cls === 'err' && has(e.text, 'APPROXIMATE');
})());
check('add hint offers QRZ only when it is available', PG.dxAddHint(true).includes('QRZ') && !PG.dxAddHint(false).includes('QRZ'));

// ---- site comparison ----
const rows = PG.compare.rows(S);
check('compare rows: the working profile joins when no site is active', S.activeSite === null && rows.length === 2 && rows[0].id === '' && rows[0].saved === false && rows[1].saved === true);
const S6 = Object.assign({}, S, { activeSite: 's1' });
check('compare rows: only saved sites when one is active', PG.compare.rows(S6).length === 1 && PG.compare.rows(S6)[0].saved === true);
const stat = (id, n, u) => ({ id, name: n, site: { lat: 51, lon: 0 }, saved: id !== '', usable: u, good: u / 2, foliage: id === 'a' ? 3 : 0, up: 100, n: 4, longest: 2.25, mutual: u / 2 });
const out = [stat('a', 'A<', 40), stat('', 'W', 20)];
const tbl = PG.compare.table(out, null, 'a');
check('compare table: ranked, trophy, active row, bars, Use and Delete only for saved sites', has(tbl, '🏆', 'class="activesite"', 'width:100%', 'width:50%', 'A&lt;', '40 h', '3 h', '40%', '2.3 h', 'data-use="a"', 'data-del="a"') && !tbl.includes('data-use=""') && has(tbl, '<th>Usable</th>'));
check('compare table with a station ranks by mutual hours and names it', has(PG.compare.table(out, dxs, null), 'Mutual with DL1ABC', '20 h') && !PG.compare.table([out[0]], null, null).includes('🏆'));
check('compare empty and hints', PG.compare.empty().includes('No sites yet') && PG.compare.hint(1, null, 30).includes('Save more sites') && has(PG.compare.hint(2, null, 30), 'usable Moon hours', '30 days') && has(PG.compare.hint(2, dxs, 14), 'both you and DL1ABC'));

// ---- link-budget card ----
const lk = AS.linkOf(S), mode = Link.MODES.find(m => m.id === 'jt65a'), ant = FX.baseStation(432).ant;
const cur = samples.find(x => x.state === 3 && x.el > 15) || samples[300];
const ctx = { S, dx: dxs, iono: null };
check('no antenna: asks for one and calculates nothing', LV.card(ctx, cur, undefined, lk, mode, '').html.includes('Nothing is calculated until you do') && LV.card(ctx, cur, {}, lk, mode, '').needIono === false);
S.ants = { 432: ant };
let card = LV.card(ctx, cur, ant, lk, mode, '');
check('card: headline chips, path loss, noise, EIRP needed, verdict, notes, Faraday offer', has(card.html, 'Your echo', 'You hear partner', 'Partner hears you', 'Echo spread', 'Fading', 'Path loss now', 'Your system noise', 'To copy you need', 'class="verdict', 'Margins are dB above the threshold', 'id="faraBtn"', 'data.html#link') && card.needIono === false);
check('card for a usable Moon has no "not usable" note; a blocked one does', !card.html.includes('not usable from your site') && LV.card(ctx, Object.assign({}, cur, { state: 1, el: 5 }), ant, lk, mode, '').html.includes('blocked, or too close to the Sun') && LV.card(ctx, Object.assign({}, cur, { state: 0, el: -5 }), ant, lk, mode, '').html.includes('below the horizon'));
check('WSJT mode notes mention the 2500 Hz threshold, other modes do not; the Q65 advice marks the selected mode', !card.html.includes('2500 Hz for a 50% chance') && (() => { const adv = Link.Q65_ADVICE[432]; const m = Link.MODES.find(x => x.id === adv); const h = LV.card(ctx, cur, ant, Object.assign({}, lk, { mode: adv }), m, '').html; return has(h, '(selected)', '2500 Hz for a 50% chance') && has(card.html, 'The WSJT-X guide suggests') && !card.html.includes('(selected)'); })());
S.faraday = true;
card = LV.card(ctx, cur, ant, lk, mode, '');
check('Faraday asked for but not loaded: says so and asks the page to fetch', card.needIono === true && has(card.html, 'Loading ionosphere maps') && LV.card(ctx, cur, ant, lk, mode, 'No backend').html.includes('No backend'));
check('Faraday: the rotation card words, using a fake estimate', (() => {
  const LC = require('../js/linkcalc.js'), orig = LC.faradayRate;
  LC.faradayRate = () => ({ r: { deg: 100, real: true, vTecu: 20, slantTecu: 30, pierceLat: 52, bparUT: 45 }, rate: -12, turns: 1.2, mins: 150 });
  const h = LV.faraday({ S, dx: dxs, iono: {} }, cur, '').html;
  LC.faradayRate = () => ({ r: { deg: 5, real: false, vTecu: 20, slantTecu: 30, pierceLat: 52, bparUT: 45 }, rate: null, turns: 0.1, mins: 0 });
  const h2 = LV.faraday({ S, dx: dxs, iono: {} }, cur, '').html;
  LC.faradayRate = () => null; const h3 = LV.faraday({ S, dx: dxs, iono: {} }, cur, '').html; LC.faradayRate = orig;
  return has(h, '100°', '1.2 turns', 'From the latest NOAA map', '−12°/h', '2.5 h', '20 TECU', 'color:var(--poor)') && has(h2, '5°', 'persistence', '—', 'slow', 'color:var(--good)') && !h2.includes('turns') && has(h3, 'too low');
})());
S.faraday = false;

// ---- chips on their own ----
check('grades: thresholds are strict less-than', LCH.grade3(0.9, 1, 3) === 'good' && LCH.grade3(1, 1, 3) === 'ok' && LCH.grade3(3, 1, 3) === 'poor');
check('chip: colour only when given, empty sub is a space', LCH.chip('k', 'v', '', 'good').includes('color:var(--good)') && LCH.chip('k', 'v').includes('style=""') && LCH.chip('k', 'v').includes('&nbsp;'));
check('esc and when', LCH.esc('<&>"') === '&lt;&amp;&gt;&quot;' && LCH.when(true, 'x') === 'x' && LCH.when(false, 'x') === '');
const ex0 = { point: 0.04, wxDb: 0.04, ground: null, groundK: 0, gDb: 0, groundBlocked: false, rainDb: 0, cloudDb: 0, wxK: 0, beam: 5 };
check('weather, pointing and atmosphere chips are absent when negligible', LCH.wxChip(ex0) === '' && LCH.ptChip(ex0, { pointErr: 1 }) === '' && LCH.atmChip(0.04, cur) === '');
check('rain only, cloud only, both', (() => { const r = LCH.wxChip(Object.assign({}, ex0, { wxDb: 1, rainDb: 1, wxK: 10 })), c = LCH.wxChip(Object.assign({}, ex0, { wxDb: 1, cloudDb: 1, wxK: 10 })), b = LCH.wxChip(Object.assign({}, ex0, { wxDb: 3, rainDb: 2, cloudDb: 1, wxK: 10 }));
  return has(r, 'rain 1.0 dB') && !r.includes('cloud 1') && !r.includes('cloud 0') && has(c, 'cloud 1.0 dB') && !c.includes('rain 1') && has(b, 'rain 2.0 dB, cloud 1.0 dB', 'var(--poor)') && has(r, 'var(--ok)'); })());
check('pointing and atmosphere chips', has(LCH.ptChip(Object.assign({}, ex0, { point: 1 }), { pointErr: 2 }), 'Pointing error', '2.0 dB echo', '2° off', 'var(--ok)') && has(LCH.atmChip(1, cur), 'Atmosphere', '2.0 dB echo', 'var(--ok)'));
const gnd = { S: { ground: 'medium' }, a: { hM: 6 } };
check('ground chip: off, blocked, negligible, or shown with the first lobe and distance', LCH.groundChip({ ground: '' }, gnd.a, cur, ex0) === '' && LCH.groundChip(gnd.S, { hM: 0 }, cur, ex0) === '' && LCH.groundChip(gnd.S, gnd.a, { el: 0 }, ex0) === ''
  && has(LCH.groundChip(gnd.S, gnd.a, { el: 2, hz: 7 }, Object.assign({}, ex0, { groundBlocked: true })), 'not used', '7.0°') && LCH.groundChip(gnd.S, gnd.a, { el: 2 }, ex0) === ''
  && has(LCH.groundChip(gnd.S, gnd.a, { el: 2 }, Object.assign({}, ex0, { ground: { lobeDeg: 1.5, reflKm: 0.4 }, gDb: -4, groundK: 12 })), 'antenna 6 m up', '1.5°', '400 m', '−8.0 dB on your echo', 'var(--poor)')
  && has(LCH.groundChip(gnd.S, gnd.a, { el: 2 }, Object.assign({}, ex0, { ground: { lobeDeg: 1.5, reflKm: 2.5 }, gDb: 1, groundK: 0 })), '2.5 km', '+2.0 dB on your echo', 'var(--good)')
  && has(LCH.groundChip(gnd.S, gnd.a, { el: 2 }, Object.assign({}, ex0, { ground: { lobeDeg: 1.5, reflKm: 2.5 }, gDb: -1, groundK: 0 })), 'var(--ok)')
  && LCH.groundChip(gnd.S, gnd.a, { el: 2 }, Object.assign({}, ex0, { ground: { lobeDeg: 1, reflKm: 1 }, gDb: 0, groundK: 0.6 })) !== '');
const geo = { dxTopo: { el: 10 } }, pol = (o) => Object.assign({ linFixed: true, delta: 30, mm: { fromPartner: 20, toPartner: -25 }, plE: 2, plIn: 0.5, plOut: 0.8 }, o);
check('polarisation chip: only for fixed linear antennas with a partner or Faraday', LCH.polChip({ geo, far: null, pol: pol({ linFixed: false }) }, dxs) === '' && LCH.polChip({ geo, far: null, pol: pol() }, null) === ''
  && has(LCH.polChip({ geo, far: null, pol: pol() }, dxs), '0.5 / 0.8 dB', 'spatial offset 30° with DL1ABC', 'Faraday not included', 'net 20° / 25°', 'var(--good)') && !LCH.polChip({ geo, far: null, pol: pol() }, dxs).includes('your echo'));
check('polarisation chip with Faraday: both ends, your echo, Moon below their horizon, no station', has(LCH.polChip({ geo, far: { me: 40, dx: 55, dxOk: true }, pol: pol({ plIn: 2 }) }, dxs), 'Faraday 40° at your end, 55° at theirs', 'your echo 2.0 dB', 'var(--ok)')
  && has(LCH.polChip({ geo, far: { me: 40, dxOk: false }, pol: pol({ plOut: 5 }) }, dxs), 'theirs not estimated', 'var(--poor)') && has(LCH.polChip({ geo: { dxTopo: { el: -3 } }, far: null, pol: pol() }, dxs), 'Moon below their horizon now')
  && has(LCH.polChip({ geo: {}, far: { me: 10 }, pol: pol() }, null), 'no DX station selected', 'Faraday 10° at your end') && !LCH.polChip({ geo: {}, far: { me: 10 }, pol: pol() }, null).includes('at theirs'));
const ec = { beamE: 0.04, beamP: 0.04, myBeam: 6, pBeam: 3, moonR: 0.26, f0E: 3.2, w50E: 0.4, spreadE: 0.5, spreadP: 0.2, dxKnown: true };
check('beam chip: absent when small, partner part only when it matters', LCH.beamChip(ec) === '' && has(LCH.beamChip(Object.assign({}, ec, { beamE: 1.5 })), 'Narrow beam', 'your 6° beam', 'var(--ok)') && !LCH.beamChip(Object.assign({}, ec, { beamE: 1.5 })).includes('partner’s')
  && has(LCH.beamChip(Object.assign({}, ec, { beamE: 4, beamP: 1 })), 'and the partner’s 3°', 'var(--poor)', '0.52° across'));
check('spread chip: fits, or loses power; wording for WSJT tones; libration note', has(LCH.spreadChip(Object.assign({}, ec, { spreadE: 0.01, spreadP: 0.01 }), { wsjt: true }, 50), 'fits in your 50 Hz tone spacing', 'var(--good)', '6.4 Hz', '2.6 Hz')
  && has(LCH.spreadChip(Object.assign({}, ec, { f0E: 7, dxKnown: false, spreadE: 3.5 }), { wsjt: false }, 10), 'Your 10 Hz bandwidth loses 3.5 dB', 'assumed to see the same libration', 'var(--poor)', '14 Hz') && !LCH.spreadChip(ec, { wsjt: true }, 50).includes('assumed'));
check('system noise chip: ground, weather and the disk temperature above 5 GHz', (() => { const me2 = { ts: 120.4, sky: 30, moon: 5.5, side: 10, atm: 3, tr: 40 }, a = LCH.noiseChip({ freq: 432 }, cur, { me: me2 }, { groundK: 0, wxK: 0 }), b = LCH.noiseChip({ freq: 10368 }, cur, { me: me2 }, { groundK: 6, wxK: 4 });
  return has(a, '120 K', 'sky 30 + Moon 5.5 + sidelobes 10 + atm 3, receiver 40') && !a.includes('disk') && has(b, 'disk', 'K at this phase', '+ ground 6', '+ rain/cloud 4'); })());
check('fading chip words', has(LCH.fadeChip({ fade: 4, fadeN: 12.4, mIn: 3, mOut: -1 }, { txS: 60 }), '−4.0 dB', '60 s transmissions', 'about 12 independent', '\u22121.0', 'var(--poor)') && has(LCH.fadeChip({ fade: 0.5, fadeN: 2.34, mIn: 3, mOut: 1 }, { txS: 1 }), '1 s of listening', 'about 2.3', 'var(--good)'));
check('verdict words and classes', has(LV.verdict('both', { name: 'JT65A' }), 's3g0', 'QSO looks possible with this partner (JT65A)') && has(LV.verdict('hearThem', {}), 's3g1', 'you can hear them') && has(LV.verdict('theyHearYou', {}), 'they would hear you') && has(LV.verdict('neither', { name: 'CW' }), 's3g2', 'Not possible with this partner in CW'));
check('band table: only with more than one band; margins coloured', (() => { S.ants = { 432: ant }; const one = LV.bandTable({ S, dx: dxs, iono: null }, cur, mode); S.ants = { 432: ant, 1296: FX.baseStation(1296).ant }; const two = LV.bandTable({ S, dx: dxs, iono: null }, cur, mode); S.ants = { 432: ant }; return one === '' && has(two, '<table', '432 MHz', '1296 MHz', 'Your echo margin', 'var(--'); })());

if (fail) { console.log(fail + ' check(s) failed'); process.exit(1); }
console.log('All page view tests passed');
