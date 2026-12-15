// The numbers and tables on data.html: built from the real models, keyed by element id. Run: node test/datatables-test.js
const DT = require('../js/datatables.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const w = { Model: require('../js/model.js'), Tagger: require('../js/tagger.js'), SegType: require('../js/segtype.js'), Link: require('../js/link.js'), SkyFeatures: require('../js/skyfeatures.js'),
  Astro: require('../js/astro.js'), Atmos: require('../js/atmos.js'), Echo: require('../js/echo.js'), QsoMap: require('../js/qsomap.js'), RainProp: require('../js/rainprop.js'), SkedLoss: require('../js/skedloss.js') };
const out = DT.build(w);
check('text values come from the models', out.text.vSpec === w.Model.SPEC && out.text.vCmb === w.Model.CMB && out.text.vTmoon === w.Link.T_MOON);
check('the Moon phase fit is printed with a true minus sign', out.text.vMoonB === String(w.Link.MOON_PHASE_FIT.b).replace('-', '−') && out.text.vMoonA === w.Link.MOON_PHASE_FIT.a);
check('grade limits and foliage losses', out.text.vG0 === w.Model.GRADE[0] && out.text.mLeaf === w.Model.DEF_LOSS.decid_leaf && out.text.mBare === w.Model.DEF_LOSS.decid_bare);
check('weather-relevance numbers come from RainProp', out.text.vWxRain === 50 && out.text.vWxCloud === 1 && out.text.vWxEl === 15 && out.text.vWxDb === 0.1);
check('QSO map cell size and sample spacing', out.text.vMapCell === w.QsoMap.CELL && out.text.vMapEvery === w.QsoMap.EVERY && out.text.vMapCell === 5);
check('tagger confidence list names every type', w.Tagger.NAMES.every(n => out.text.tagConf.includes(n)));
check('camera AI numbers come from SegType', out.text.aiBand === 15 && out.text.aiUnsure === 70 && out.text.aiFoliage === 60 && out.text.aiVotes === 3 && out.text.aiSize === '4.4' && out.text.aiRuntime === '14.8' && out.text.aiSide === 384);
const tables = ['featTable', 'coldTable', 'hotTable', 'linkLossTable', 'linkNoiseTable', 'skyTable', 'sunFluxTable', 'sunTable', 'ituTable', 'lossTable',
  'gradeImpactTable', 'amFitTable', 'foliageModelsTable', 'bandTable', 'atmTable', 'echoTable'];
check('every table is built as HTML rows', tables.every(t => /^<tr><th>/.test(out.html[t]) && out.html[t].endsWith('</tr>')), tables.filter(t => !out.html[t]).join(','));
check('the link loss table has one row per Handbook band', out.html.linkLossTable.split('<tr>').length - 1 === Object.keys(w.Link.TABLE_LOSS).length + 1);
check('echo spread figures are filled in', Number(out.text.vSpreadMed) > 0 && Number(out.text.vSpreadMax) >= Number(out.text.vSpreadMed));
check('without the echo model its table is left out', DT.build(Object.assign({}, w, { Echo: undefined })).html.echoTable === undefined);
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All data-table tests passed');
