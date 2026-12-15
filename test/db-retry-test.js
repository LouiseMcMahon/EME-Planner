// server/db/retry.js: a database waking from auto-pause is waited for; anything else is not retried.
const { withResumeRetry, isResuming, DELAYS } = require('../server/db/retry.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const all = (...c) => c.every(Boolean);
const resuming = () => Object.assign(new Error('The Aurora DB instance is resuming after being auto-paused'), { name: 'DatabaseResumingException' });
const flaky = failures => { let n = 0; return { calls: () => n, fn: async () => { if (n++ < failures) throw resuming(); return 'ok'; } }; };
const thrownBy = async p => { try { await p; return null; } catch (e) { return e; } };
const recorder = () => { const waits = []; return { waits, sleep: async ms => { waits.push(ms); } }; };

function recognition() {
  check('recognises the Data API error by name', all(isResuming(resuming()), isResuming({ name: 'DatabaseResumingException' })));
  check('recognises it by message too', isResuming(new Error('Database is resuming, try later')));
  check('other errors and empty values are not "resuming"', all(!isResuming(new Error('syntax error')), !isResuming(null), !isResuming(undefined), !isResuming({})));
}

async function waiting() {
  let { waits, sleep } = recorder(), f = flaky(0);
  check('no wait when the database is up', all(await withResumeRetry(f.fn, { sleep }) === 'ok', f.calls() === 1, waits.length === 0));
  ({ waits, sleep } = recorder()); f = flaky(3);
  check('waits 1, 2, 3 s then succeeds', all(await withResumeRetry(f.fn, { sleep }) === 'ok', f.calls() === 4, waits.join() === '1000,2000,3000'));
  const seen = []; ({ sleep } = recorder()); f = flaky(2);
  await withResumeRetry(f.fn, { sleep, onWait: n => seen.push(n) });
  check('reports each wait (1, 2) so the page can say it is waking', seen.join() === '1,2');
}

async function givingUp() {
  let { waits, sleep } = recorder(), f = flaky(100);
  const err = await thrownBy(withResumeRetry(f.fn, { sleep }));
  check('gives up after about 30 s and rethrows', all(err.name === 'DatabaseResumingException', f.calls() === DELAYS.length + 1, waits.reduce((a, b) => a + b, 0) === 30000), waits.join());
  ({ waits, sleep } = recorder()); let calls = 0;
  const other = await thrownBy(withResumeRetry(async () => { calls++; throw new Error('syntax error at or near'); }, { sleep }));
  check('other errors are thrown at once, not retried', all(other.message.startsWith('syntax'), calls === 1, waits.length === 0));
}

(async () => {
  recognition(); await waiting(); await givingUp();
  if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All retry tests passed');
})().catch(e => { console.error(e); process.exit(1); });
