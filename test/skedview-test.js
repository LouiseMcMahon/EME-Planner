// The wording and tables of the sked pages (js/skedview.js). Run: node test/skedview-test.js
const V = require('../js/skedview.js'), SS = require('../js/skedshare.js'), Share = require('../server/share.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ': ' + extra : '')); };
const T = (d, h, m) => Date.UTC(2026, 11, d, h, m);

check('esc: the five characters that matter', V.esc('<a href="x" onclick=\'y\'>&</a>') === '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;' && V.esc(5) === '5');
check('name: the label, or "a station" when there is none', V.nameOf({ label: 'G4X' }) === 'G4X' && V.nameOf({ label: '' }) === 'a station');
check('duration: minutes under an hour, then hours with the minutes', V.durText(59 * 60000) === '59 min' && V.durText(60 * 60000) === '1 h' && V.durText(61 * 60000) === '1 h 01 min' && V.durText(125 * 60000) === '2 h 05 min' && V.durText(10.5 * 3600000) === '10 h 30 min');
check('span: one day, then across midnight', V.spanText({ t0: T(19, 14, 20), t1: T(19, 17, 5) }, 'utc') === 'Sat 19 Dec 14:20–17:05 UTC (2 h 45 min)' &&
  V.spanText({ t0: T(19, 22, 45), t1: T(20, 9, 5) }, 'utc') === 'Sat 19 Dec 22:45–Sun 20 Dec 09:05 UTC (10 h 20 min)');
check('span: a window that ends exactly at midnight stays on its own day', V.spanText({ t0: T(19, 22, 0), t1: T(20, 0, 0) }, 'utc') === 'Sat 19 Dec 22:00–00:00 UTC (2 h)');
check('band names: from the band table, and the frequency alone when it is not in it', V.bandName(144) === '2 m (144 MHz)' && V.bandName(432) === '70 cm (432 MHz)' && V.bandName(1234) === '(1234 MHz)');
check('quality: under 0.05 dB is the best, else the dB worse', V.qualityText(0) === 'the best of the period' && V.qualityText(0.049) === 'the best of the period' && V.qualityText(0.05) === '0.1 dB worse than the best' && V.qualityText(2.34) === '2.3 dB worse than the best');

const verdict = (a, b) => V.verdictText({ a, b }, 'jt65a', 'G4X');
check('verdict: both ways, one way each, neither', verdict(2, 1.5) === 'Should work both ways in JT65A (you hear them +2.0 dB, they hear you +1.5 dB).' &&
  verdict(2, -1.5) === 'You should hear G4X but they may not hear you in JT65A (you hear them +2.0 dB, they hear you -1.5 dB).' &&
  verdict(-2, 1.5) === 'G4X should hear you but you may not hear them in JT65A (you hear them -2.0 dB, they hear you +1.5 dB).' &&
  verdict(-2, -1.5) === 'Neither end is likely to copy the other in JT65A (you hear them -2.0 dB, they hear you -1.5 dB).');
check('verdict: exactly at the threshold is enough; the mode is named', verdict(0, 0).startsWith('Should work both ways') && V.verdictText({ a: 1, b: 1 }, 'cw', 'x').includes('in CW'));
check('verdict: no antenna figures says what to do', V.verdictText({ a: null, b: null }, 'jt65a', 'G4X') === 'Enter your antenna gain and power, and ask them to share theirs, to see whether the link works.');
check('no windows: the days and the minimum are in the sentence', V.noWindows(14) === 'No time in the next 14 days when the Moon is usable at both stations for at least 30 minutes. Try more days, a lower minimum elevation or another band.');

const w = (t0, t1, excess, a = 1, b = 1) => ({ t0, t1, peakT: t0 + 3600000, excess, aEl: 41.6, bEl: 9.4, grade: 1, margin: { a, b } });
const res = { count: 3, best: 1, windows: [w(T(19, 14, 20), T(19, 17, 5), 0), w(T(20, 14, 0), T(20, 16, 0), 1.26, -1, 2)] };
const o = { name: 'G4X', freq: 144, days: 14, start: T(16, 0, 0), tz: 'utc', mode: 'jt65a' };
const text = V.summaryText(res, o).split('\n');
check('summary: a heading, then one numbered line per window with the best time, quality and elevations', text.length === 3 && text[0] === 'Moon windows for a sked with G4X on 2 m (144 MHz), 14 days from Wed 16 Dec:' &&
  text[1] === '1. Sat 19 Dec 14:20–17:05 UTC (2 h 45 min) · best around 15:20 · the best of the period · Moon 42° for me, 9° for you' &&
  text[2] === '2. Sun 20 Dec 14:00–16:00 UTC (2 h) · best around 15:00 · 1.3 dB worse than the best · Moon 42° for me, 9° for you', text.join(' | '));
check('summary: with no windows it says why', V.summaryText({ windows: [], count: 0 }, o) === 'Moon windows for a sked with G4X on 2 m (144 MHz), 14 days from Wed 16 Dec:\n' + V.noWindows(14));

const html = V.resultsHtml(res, o);
check('table: one row and one verdict row per window, with the numbers', (html.match(/class="skwin"/g) || []).length === 2 && (html.match(/class="skverdict"/g) || []).length === 2 && html.includes('<td>15:20</td>') && html.includes('<td>42° / 9°</td>') && html.includes('<td>ok</td>'));
check('table: the windows are numbered and the verdicts are per window', html.includes('<td>1</td>') && html.includes('<td>2</td>') && html.includes('Should work both ways') && html.includes('G4X should hear you but you may not hear them'));
check('table: says how many there are in all and how many are listed', html.includes('3 windows in all; the best 2 are listed.') && V.resultsHtml({ count: 1, windows: [w(T(19, 14, 0), T(19, 15, 0), 0)] }, o).includes('1 window in all; the best 1 are listed.'));
check('table: nothing found gives the sentence only', V.resultsHtml({ count: 0, windows: [] }, o) === '<p class="hint">' + V.esc(V.noWindows(14)) + '</p>');
check('table: a name with markup in it cannot add any', !V.resultsHtml(res, Object.assign({}, o, { name: '<img src=x onerror=alert(1)>' })).includes('<img') && V.resultsHtml(res, Object.assign({}, o, { name: '<b>' })).includes('&lt;b&gt;'));

const view = Share.publicView({ lat: 51.5, lon: -0.12, horizon: { bin: 5, el: new Array(72).fill(0) }, ants: {} }, { label: 'G4X', bands: [144, 432], updatedAt: '2026-12-15T10:00:00.000Z' });
check('who: name, locator and bands; the hint says what is and is not shared', V.whoText(view) === 'G4X · locator IO91wm · 2 m (144 MHz), 70 cm (432 MHz)' && /6-character locator square is shared, not an exact position/.test(V.whoHint(view)) && V.whoHint(view).endsWith('Updated 2026-12-15.'));
check('who: no date is no date', V.whoHint(Object.assign({}, view, { updatedAt: undefined })).endsWith('Updated .') && V.whoText(Object.assign({}, view, { label: '' })).startsWith('a station · '));
const S = SS.savedState({ lat: 41.7, lon: -72.7, horizon: { bin: 5, el: new Array(72).fill(0) }, ants: { 144: { gain: 12, pw: 100 } } }, 144);
check('saved station text: the locator and whether antenna figures exist for the band', V.savedText(S, 144) === 'Using your saved station: locator FN31pq, with your 2 m (144 MHz) antenna and radio figures.' &&
  V.savedText(SS.savedState({ lat: 41.7, lon: -72.7, horizon: { bin: 5, el: [0] } }, 432), 432).endsWith('You have no antenna figures saved for 70 cm (432 MHz), so typical receiver noise is assumed.'));

const raw = { freq: 432, ants: { 144: { gain: 1, pw: 5 }, 1296: {}, 2320: { gain: 3 } } };
const bands = V.bandChoices(raw, null);
check('bands offered: every band once, labelled', bands.length === 15 && bands[0].label === '6 m (50 MHz)' && new Set(bands.map(b => b.f)).size === 15 && bands.some(b => b.f === 2304) && bands.some(b => b.f === 2320));
check('bands ticked at first: those with antenna figures, and the planner\'s own band', bands.filter(b => b.checked).map(b => b.f).join() === '144,432,2320' && bands.find(b => b.f === 144).hasAnt && !bands.find(b => b.f === 1296).hasAnt && !bands.find(b => b.f === 432).hasAnt);
check('bands ticked with a share: exactly the shared bands', V.bandChoices(raw, { bands: [50, 1296] }).filter(b => b.checked).map(b => b.f).join() === '50,1296');
check('bands with nothing saved: none ticked', V.bandChoices(null, null).filter(b => b.checked).length === 0 && V.bandChoices({}, null).length === 15);
check('link: the planner beside the page, with the code', V.linkUrl('https://x.test/app/share.html?sandbox=1#a', 'abc_-') === 'https://x.test/app/index.html?c=abc_-');
check('link: sked.html beside the page, with the code, and no query or hash from this one', V.quickUrl('https://x.test/app/share.html?sandbox=1#a', 'abc_-') === 'https://x.test/app/sked.html?c=abc_-' && V.quickUrl('http://127.0.0.1:8815/share.html', 'q') === 'http://127.0.0.1:8815/sked.html?c=q');
check('owner wording is present', ['needSignIn', 'noStation', 'shows', 'saved', 'stopped', 'copied', 'copyFailed', 'needBand', 'stopAsk'].every(k => typeof V.OWNER[k] === 'string' && V.OWNER[k].length > 10) && /not your exact position/.test(V.OWNER.shows) && /QRZ login/.test(V.OWNER.shows));
check('no link: says where the page comes from', /opens from a link that someone sends you/.test(V.NO_LINK));
check('form hint: nothing typed is sent anywhere', /stay in this browser/.test(V.FORM_HINT) && /Nothing you type here is sent/.test(V.FORM_HINT));

if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All sked wording tests passed');

check('joinedText names who shared and says what to do next', V.joinedText({ label: 'M7NHD' }).startsWith('M7NHD shared their station.') && /obstructions/.test(V.joinedText({})) && V.joinedText({}).startsWith('a station shared'));
check('joinFailed asks for a new link', /ask them for a new one/.test(V.joinFailed));
