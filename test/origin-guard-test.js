// Only CloudFront may call the API: requests without the secret header are refused, and a missing secret setting refuses everything.
// Run: node test/origin-guard-test.js
const { guardOrigin, HEADER } = require('../server/origin-guard.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
(async () => {
  let calls = 0;
  const inner = async e => { calls++; return { statusCode: 200, body: 'in:' + e.rawPath }; };
  const g = guardOrigin('s3cret-value', inner), ev = h => ({ rawPath: '/api/x', headers: h });
  check('the header name', HEADER === 'x-origin-verify');
  check('with the right header the request goes through', (await g(ev({ 'x-origin-verify': 's3cret-value' }))).body === 'in:/api/x' && calls === 1);
  check('the header name is not case sensitive', (await g(ev({ 'X-Origin-Verify': 's3cret-value' }))).statusCode === 200);
  const no = await g(ev({}));
  check('without the header it is refused with 403 and the handler never runs', no.statusCode === 403 && JSON.parse(no.body).error === 'forbidden' && calls === 2);
  check('a wrong value, a prefix and a longer value are refused', (await Promise.all(['wrong', 's3cret', 's3cret-value-and-more', ''].map(v => g(ev({ 'x-origin-verify': v }))))).every(r => r.statusCode === 403) && calls === 2);
  check('no headers at all, or no event, is refused', (await g({ rawPath: '/x' })).statusCode === 403 && (await g(undefined)).statusCode === 403);
  check('with no secret configured everything is refused, even an empty header', (await Promise.all([undefined, ''].map(s => guardOrigin(s, inner)(ev({ 'x-origin-verify': s || '' }))))).every(r => r.statusCode === 403) && calls === 2);
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All origin-guard tests passed');
})();
