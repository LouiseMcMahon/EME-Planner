// js/analytics.js: the event allowlist, when the page may send a count, and the visitor address CloudFront passes on.
const A = require('../js/analytics.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const base = { sandbox: false, hostname: 'eme.example.org', dnt: null, webdriver: false };

check('every listed event is accepted', A.EVENTS.every(n => A.eventName({ name: n }) === n));
check('the list holds the page view and the feature events', ['page_view', 'scan_saved', 'site_saved', 'faraday_on', 'qrz_lookup'].every(n => A.EVENTS.includes(n)) && A.EVENTS.length === 5);
for (const [label, body] of [['an unknown name', { name: 'x' }], ['no name', {}], ['a number', { name: 5 }], ['null', null], ['a prototype key', { name: 'constructor' }], ['an array holding a name', { name: ['page_view'] }]]) {
  check('refused: ' + label, A.eventName(body) === null);
}
check('extra fields are ignored, only the name is read', A.eventName({ name: 'page_view', lat: 52 }) === 'page_view');

check('a normal visit is counted', A.shouldTrack(base) === true);
check('not in the sandbox', A.shouldTrack(Object.assign({}, base, { sandbox: true })) === false);
check('not in an automated browser', A.shouldTrack(Object.assign({}, base, { webdriver: true })) === false);
check('not with Do Not Track on ("1")', A.shouldTrack(Object.assign({}, base, { dnt: '1' })) === false);
check('not with Do Not Track on ("yes")', A.shouldTrack(Object.assign({}, base, { dnt: 'yes' })) === false);
check('Do Not Track off ("0") is counted', A.shouldTrack(Object.assign({}, base, { dnt: '0' })) === true);
for (const h of ['localhost', '127.0.0.1', '[::1]', 'a.localhost', 'x.test']) check('not on ' + h, A.shouldTrack(Object.assign({}, base, { hostname: h })) === false);
for (const h of ['ab.localhost', 'a.b.localhost', 'ab.test', 'a.b.test']) check('not on ' + h, A.shouldTrack(Object.assign({}, base, { hostname: h })) === false);
for (const h of ['mylocalhost.org', 'notlocalhost', 'localhost.example.org', 'x127.0.0.1', '127.0.0.12', 'test.example.org', 'attest.com', 'a.test.org']) check('a real host that only looks similar is counted: ' + h, A.shouldTrack(Object.assign({}, base, { hostname: h })) === true);
check('a missing hostname is not an error', A.shouldTrack({}) === true);

check('IPv4 address without its port', A.viewerAddress('203.0.113.9:4711') === '203.0.113.9');
check('IPv6 address without its port', A.viewerAddress('[2001:db8::1]:4711') === '2001:db8::1');
check('no header gives an empty address', A.viewerAddress(undefined) === '' && A.viewerAddress('') === '');
check('a bare address is kept', A.viewerAddress('198.51.100.7') === '198.51.100.7');
check('text around an IPv6 address in brackets is not taken for one', A.viewerAddress('x[2001:db8::1]:4711') === 'x[2001:db8::1]:4711' && A.viewerAddress('[2001:db8::1]:4711x') === '[2001:db8::1]:4711x');
check('an address with more than one colon-number is kept whole', A.viewerAddress('1.2.3.4:5:6') === '1.2.3.4:5:6' && A.viewerAddress('1.2.3.4:5x') === '1.2.3.4:5x');
check('spaces are trimmed', A.viewerAddress('  198.51.100.7:1  ') === '198.51.100.7');
process.exit(fail ? 1 : 0);
