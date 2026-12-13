// Tests for js/showrules.js: which band-dependent inputs the planner shows. Run: node test/showrules-test.js
const SR = require('../js/showrules.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const S = (freq, o) => Object.assign({ freq, wx: {}, ants: {} }, o);
const bands = [50, 144, 432, 902, 1296, 2320, 3400, 10368, 24048];
const row = fn => bands.map(f => +fn(f)).join('');

// rain and cloud
check('weather: hidden on the low bands, shown from 2.3 GHz', row(f => SR.weatherShown(S(f))) === '000001111');
check('weather: an entered rain or cloud value keeps the inputs visible', SR.weatherShown(S(432, { wx: { rain: 5 } })) && SR.weatherShown(S(432, { wx: { cloud: 0.5 } }))
  && !SR.weatherShown(S(432, { wx: { rain: 0, cloud: 0 } })) && !SR.weatherShown(S(432, { wx: { rainH: 4 } })) && !SR.weatherShown({ freq: 432 }));

// Faraday
check('faraday: shown up to 902 MHz, hidden from 1296 MHz', row(f => SR.faradayShown(S(f))) === '111100000');
check('faraday: switched on keeps it visible', SR.faradayShown(S(10368, { faraday: true })) && !SR.faradayShown(S(10368, { faraday: false })));

// ground
check('ground: shown up to 902 MHz, hidden from 1296 MHz with the typical beam', row(f => SR.groundShown(S(f), undefined)) === '111100000');
check('ground: a ground type or antenna height that was entered keeps it visible', SR.groundShown(S(10368, { ground: 'wet' }), {}) && SR.groundShown(S(10368), { hM: 6 })
  && !SR.groundShown(S(10368), { hM: 0 }) && !SR.groundShown(S(10368, { ground: '' }), null));
check('ground: the beam you set decides', !SR.groundShown(S(1296, { beam: 3 }), {}) && SR.groundShown(S(1296, { beam: 40 }), {}));

// pointing
check('pointing: hidden on the widest beams, shown from 432 MHz up', row(f => SR.pointingShown(S(f), undefined)) === '001111111');
check('pointing: an entered error keeps it visible; the beam you set decides', SR.pointingShown(S(144), { pointErr: 1 }) && !SR.pointingShown(S(144), { pointErr: 0 })
  && SR.pointingShown(S(144, { beam: 3 }), {}) && !SR.pointingShown(S(10368, { beam: 40 }), {}));
check('the cut-offs', JSON.stringify(SR.SHOW) === JSON.stringify({ faradayTecu: 30, faradayBPar: 4e-5, faradayMinDeg: 15, groundMinDb: 0.5,
  groundHeightsM: [3, 6], groundEls: [5, 10, 20, 40], pointRefDeg: 1, pointMinDb: 0.1 }));
process.exit(fails ? 1 : 0);
