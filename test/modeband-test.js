// Tests for js/modeband.js: which modes each band offers. Run: node test/modeband-test.js
const MB = require('../js/modeband.js'), W = require('../js/wsjtmodes.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const ids = f => MB.forBand(W.MODES, W.Q65_ADVICE, f).map(m => m.id);
const names = f => ids(f).join(',');

check('6 m: CW, JT65A, Q65 A/B in the three periods, Custom', names(50) === 'cw,jt65a,q65-30a,q65-30b,q65-60a,q65-60b,q65-120a,q65-120b,custom', names(50));
check('2 m: JT65A and B, Q65 A/B', names(144) === 'cw,jt65a,jt65b,q65-30a,q65-30b,q65-60a,q65-60b,q65-120a,q65-120b,custom', names(144));
check('70 cm: JT65B and C, Q65 A to C', names(432) === 'cw,jt65b,jt65c,q65-30a,q65-30b,q65-30c,q65-60a,q65-60b,q65-60c,q65-120a,q65-120b,q65-120c,custom', names(432));
check('23 cm: JT65C only, Q65 B to D', names(1296) === 'cw,jt65c,q65-30b,q65-30c,q65-30d,q65-60b,q65-60c,q65-60d,q65-120b,q65-120c,q65-120d,custom', names(1296));
check('6 cm: JT4F appears, JT4G does not', ids(5760).includes('jt4f') && !ids(5760).includes('jt4g') && ids(5760).includes('jt65c'));
check('10 GHz: JT4F and G, JT65C, Q65 C to E', ids(10368).includes('jt4f') && ids(10368).includes('jt4g') && ids(10368).includes('q65-60e') && !ids(10368).includes('q65-60b') && ids(10368).includes('jt65c'));
check('24 GHz: no JT65, Q65 D and E only', names(24048) === 'cw,jt4f,jt4g,q65-30d,q65-60d,q65-60e,q65-120d,q65-120e,custom', names(24048));
check('JT65 ranges: the edges are included', ids(144).includes('jt65a') && ids(144).includes('jt65b') && ids(432).includes('jt65b') && ids(432).includes('jt65c') && ids(10368).includes('jt65c') && !ids(10369 + 0).includes('jt65c') && !ids(145).includes('jt65a') && !ids(433).includes('jt65b'));
check('JT4 edges: from 5760 and 10368 MHz', !ids(5759).includes('jt4f') && ids(5760).includes('jt4f') && !ids(10367).includes('jt4g') && ids(10368).includes('jt4g'));
check('CW and Custom are always offered', [50, 432, 77184].every(f => ids(f)[0] === 'cw' && ids(f).slice(-1)[0] === 'custom'));

check('advice: named bands give the guide submode', MB.adviceFor(432, W.Q65_ADVICE) === 'q65-60b' && MB.adviceFor(1296, W.Q65_ADVICE) === 'q65-60c');
check('advice: unnamed bands use the nearest band by ratio', MB.adviceFor(70, W.Q65_ADVICE) === 'q65-60a' && MB.adviceFor(222, W.Q65_ADVICE) === 'q65-60a' && MB.adviceFor(902, W.Q65_ADVICE) === 'q65-60c');
check('advice: nearest is by ratio, not difference', MB.adviceFor(100, { 50: 'a1', 400: 'a2' }) === 'a1' && MB.adviceFor(250, { 50: 'a1', 400: 'a2' }) === 'a2' && MB.adviceFor(120, { 50: 'a1', 400: 'a2' }) === 'a1' && MB.adviceFor(150, { 50: 'a1', 400: 'a2' }) === 'a2');
check('advice: a tie is the lower band whatever the order', MB.adviceFor(100, { 200: 'a2', 50: 'a1' }) === 'a1');
check('advice: a tie goes to the first (lower) band', MB.adviceFor(100, { 50: 'a1', 200: 'a2' }) === 'a1');

const L = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
check('pick: keeps the current mode when listed', MB.pick(L, 'y', 'z') === 'y');
check('pick: else the advised mode', MB.pick(L, 'q', 'z') === 'z');
check('pick: else the first listed', MB.pick(L, 'q', 'w') === 'x');

const v = MB.view(W.MODES, W.Q65_ADVICE, 10368, 'jt65a');
check('view: a mode the band does not offer is replaced by the advised one', v.mode === 'q65-60d', v.mode);
check('view: options are joined with nothing between', v.html === MB.forBand(W.MODES, W.Q65_ADVICE, 10368).map(m => '<option value="' + m.id + '">' + m.name + '</option>').join(''));
check('view: options are markup for the listed modes', v.html.startsWith('<option value="cw">CW (marginal copy)</option>') && v.html.includes('<option value="q65-60e">Q65-60E</option>') && !v.html.includes('jt65a'));
check('view: JT65A stays selected on 2 m', MB.view(W.MODES, W.Q65_ADVICE, 144, 'jt65a').mode === 'jt65a');
check('view: custom stays selected anywhere', MB.view(W.MODES, W.Q65_ADVICE, 24048, 'custom').mode === 'custom');
process.exit(fails ? 1 : 0);
