// Guards data.html ("Data & sources") against going stale.
// If this fails because the FINGERPRINT changed, you changed a number, formula input or data source that the page documents.
// 1) Update data.html so it is true (sources, assumptions, verification status), 2) bump "Last reviewed" in it,
// 3) only then update EXPECTED below. See CLAUDE.md.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const EC = require('../js/echo.js'), AT = require('../js/atmos.js'), M = require('../js/model.js'), F = require('../js/skyfeatures.js'), LK = require('../js/link.js'), FR = require('../js/faraday.js'), WM = require('../js/wmm.js'), T = require('../js/tagger.js'), SM = require('../js/skymap-data.js'), QM = require('../js/qsomap.js'), WD = require('../js/worldmap-data.js');
let fails = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d ? ' (' + d + ')' : '')); if (!ok) fails++; };
const html = fs.readFileSync(path.join(__dirname, '..', 'data.html'), 'utf8');

// every section that must exist
for (const id of ['astro', 'sky', 'features', 'link', 'faraday', 'obstructions', 'tagger', 'measure', 'privacy', 'qsomap', 'status', 'refs']) check('data.html has section #' + id, html.includes('id="' + id + '"'));
// the sources and honesty labels must be present
for (const t of ['Natural Earth', 'Remazeilles', 'P.833', 'Meeus', 'LAMBDA', 'Published data', 'Our assumption', 'Not verified', 'Last reviewed']) check('data.html mentions ' + t, html.includes(t));
// live values are wired
for (const id of ['vSpec', 'vCmb', 'vG0', 'vG1', 'skyTable', 'sunTable', 'ituTable', 'gradeImpactTable', 'amFitTable', 'foliageModelsTable', 'lossTable', 'depthList', 'mBare', 'tropicsDeg', 'seasonRule', 'mLeaf', 'mEver', 'aiBand', 'aiUnsure', 'aiFoliage', 'aiVotes', 'aiSize', 'aiSize2', 'aiRuntime', 'aiRuntime2', 'aiSide', 'tagConf', 'featTable', 'coldTable', 'hotTable', 'sunFluxTable', 'linkLossTable', 'linkNoiseTable', 'bandTable', 'atmTable', 'echoTable', 'vTmoon2', 'vMoonA', 'vMoonB', 'vSpreadMed', 'vSpreadMax', 'vMapCell', 'vMapEvery', 'vWxRain', 'vWxCloud', 'vWxEl', 'vWxDb', 'vSkedSpan']) check('data.html has live slot ' + id, html.includes('id="' + id + '"'));
const dj = fs.readFileSync(path.join(__dirname, '..', 'js', 'datatables.js'), 'utf8');
for (const k of ['M.SPEC', 'M.CMB', 'M.GRADE', 'Lk.SUN_FLUX', 'M.DEPTHS', 'M.ITU_WOODLAND', 'M.DEF_LOSS', 'T.MIN_CONF']) check('js/datatables.js reads ' + k, dj.includes(k));
// the last-reviewed date is a real date, not in the future
const m = /id="reviewed">(\d{4}-\d{2}-\d{2})</.exec(html); check('Last reviewed is a valid date', !!m && !isNaN(Date.parse(m[1])) && Date.parse(m[1]) <= Date.now() + 864e5, m && m[1]);

// fingerprint of everything the page documents
const SKL = require('../js/skedloss.js');
const SG = require('../js/segtype.js');
const snapshot = JSON.stringify({ SEG: [SG.BAND, SG.RUN, SG.MIN_VOTES, SG.MIN_FOLIAGE_CONF, SG.UNSURE_BELOW, SG.VOTE_CAP, SG.GROUPS, SG.MODEL.sha256, SG.MODEL.longSide, SG.RUNTIME.bytes], SKED: [SKL.SPAN_DB, SKL.STOPS], SPEC: M.SPEC, CMB: M.CMB, GRADE: M.GRADE, SUN: [LK.SUN_FLUX, [50, 144, 432, 1296, 2320, 3400, 5760, 10368].map(f => LK.sunKeepDefault(f))], DEPTHS: M.DEPTHS, ITU: M.ITU_WOODLAND, FOLIAGE_REF: [M.AM_FITS, M.weissberger(432, 4), M.ituSlant(432, 4, 30)], LOSS: M.DEF_LOSS, TROPICS: [M.TROPICS_DEG, M.SEASON], TYPES: M.TYPES, CONF: T.MIN_CONF, NAMES: T.NAMES, FARADAY: [FR.K, WM.EPOCH, WM.VALID_TO], LINK: [LK.ETA, LK.R, LK.D_MEAN, LK.T_MOON, LK.TABLE_LOSS, LK.NOISE, LK.BASE, LK.MODES, LK.SUN_TB_MM], MOONPHASE: LK.MOON_PHASE_FIT, ECHO: [EC.PROFILE_F, EC.PROFILE, EC.SPIN, EC.moonPoleJ2000(2451545).map(v => +v.toFixed(6))], ATM: [AT.REF, AT.TM, [1296, 10368, 24048, 47088, 77184].map(f => +AT.zenithDb(f).toFixed(4))], BANDS: fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').match(/<option value="\d+"/g).join(), FEATURES: F.list.map(f => [f.id, f.ra, f.dec, f.l, f.b, f.inMap]), COLD: M.coldSpots(3, 25).map(c => [c.l, c.b]), HOT: M.hotSpots(3, 14, 8).map(c => [c.l, c.b]), LOOPS: F.loops.map(l => [l.l, l.b, l.radius]),
  map: crypto.createHash('sha256').update(Buffer.from(SM.data.buffer, SM.data.byteOffset, SM.data.byteLength)).digest('hex').slice(0, 16), mapSrc: SM.source, SHOW: [require('../js/showrules.js').SHOW, require('../js/rainprop.js').WX_MATTERS], QSOMAP: [QM.CELL, QM.EVERY, WD.source, WD.rings.length, WD.rings.reduce((n, r) => n + r.length, 0)] });
const fp = crypto.createHash('sha256').update(snapshot).digest('hex').slice(0, 16);
const EXPECTED = '61d3e2e7ca3f1425';
check('documented constants unchanged since the page was last reviewed', fp === EXPECTED, 'fingerprint ' + fp + (fp === EXPECTED ? '' : ' (expected ' + EXPECTED + '): review data.html, bump its date, then update EXPECTED'));
if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All data-page tests passed');
