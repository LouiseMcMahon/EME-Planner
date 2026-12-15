// server/events.js: anonymous usage counting. Visitors are daily keyed hashes, counted once a day, and forgotten after two days. Uses in-memory PostgreSQL.
const { createDb } = require('../server/db/client.js');
const { createEvents, visitorHash, metricLine, dayOf } = require('../server/events.js');
const T = require('../server/db/schema.js');
const { createApi } = require('../server/routes.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const T0 = Date.parse('2026-12-15T10:00:00Z'), DAY = 86400e3;

const h1 = visitorHash('k', '2026-12-15', '203.0.113.9', 'UA');
check('a hash is 64 hex characters', /^[0-9a-f]{64}$/.test(h1));
check('same visitor, same day: same hash', h1 === visitorHash('k', '2026-12-15', '203.0.113.9', 'UA'));
check('next day: different hash', h1 !== visitorHash('k', '2026-12-16', '203.0.113.9', 'UA'));
check('another address: different hash', h1 !== visitorHash('k', '2026-12-15', '203.0.113.10', 'UA'));
check('another browser: different hash', h1 !== visitorHash('k', '2026-12-15', '203.0.113.9', 'UA2'));
check('another secret: different hash', h1 !== visitorHash('k2', '2026-12-15', '203.0.113.9', 'UA'));
check('the hash does not contain the address', !h1.includes('203'));
check('the day is UTC', dayOf(Date.parse('2026-12-15T23:59:59Z')) === '2026-12-15' && dayOf(Date.parse('2026-12-16T00:00:00Z')) === '2026-12-16');

const line = JSON.parse(metricLine('Events', 1, 'page_view', 5));
check('event metric: namespace, dimension and value', line._aws.CloudWatchMetrics[0].Namespace === 'EmePlanner/Usage' && JSON.stringify(line._aws.CloudWatchMetrics[0].Dimensions) === '[["Event"]]' && line.Event === 'page_view' && line.Events === 1 && line._aws.Timestamp === 5);
const bare = JSON.parse(metricLine('Visitors', 1, null, 6));
check('visitor metric has no dimension and no Event field', JSON.stringify(bare._aws.CloudWatchMetrics[0].Dimensions) === '[[]]' && !('Event' in bare) && bare.Visitors === 1);
check('metric unit is Count', line._aws.CloudWatchMetrics[0].Metrics[0].Unit === 'Count' && line._aws.CloudWatchMetrics[0].Metrics[0].Name === 'Events');
check('the default timestamp is now', Math.abs(JSON.parse(metricLine('Events', 1, 'x'))._aws.Timestamp - Date.now()) < 5000);

const visitorsIn = out => out.filter(l => 'Visitors' in l).length, eventsIn = out => out.filter(l => 'Events' in l);

async function counting(db) {
  let t = T0; const out = [];
  const ev = createEvents({ db, secret: 'k', emit: l => out.push(JSON.parse(l)), now: () => t });
  await ev.record({ name: 'page_view', addr: '203.0.113.9', ua: 'UA' });
  check('first event: counted, and a new visitor', eventsIn(out).length === 1 && eventsIn(out)[0].Event === 'page_view' && visitorsIn(out) === 1);
  await ev.record({ name: 'scan_saved', addr: '203.0.113.9', ua: 'UA' });
  check('same visitor again: event counted, not a new visitor', eventsIn(out).length === 2 && eventsIn(out)[1].Event === 'scan_saved' && visitorsIn(out) === 1);
  await ev.record({ name: 'page_view', addr: '198.51.100.7', ua: 'UA' });
  check('another visitor is a new visitor', visitorsIn(out) === 2);
  const rows = await db.select().from(T.visitorDays);
  check('stored: only the day and a hash, no address or browser', rows.length === 2 && rows.every(r => Object.keys(r).sort().join() === 'day,hash' && !/203|198|UA/.test(r.hash)));
  t = T0 + DAY;
  await ev.record({ name: 'page_view', addr: '203.0.113.9', ua: 'UA' });
  check('next day, same person: a new visitor again (nothing links days)', visitorsIn(out) === 3 && (await db.select().from(T.visitorDays)).length === 3);
  await ev.record({ name: 'page_view' });
  check('a request with no address or browser is still counted', eventsIn(out).length === 5);
  return { ev, setTime: v => { t = v; } };
}

async function purging(db, { ev, setTime }) {
  setTime(T0 + DAY);
  check('purge keeps today and yesterday', await ev.purge(2) === 0 && (await db.select().from(T.visitorDays)).length === 4);
  setTime(T0 + 2 * DAY);
  check('purge keeps a two-day-old day', await ev.purge(2) === 0);
  setTime(T0 + 3 * DAY);
  check('purge removes days older than two days and reports how many', await ev.purge(2) === 2 && (await db.select().from(T.visitorDays)).every(r => r.day >= '2026-12-16'));
  check('purge defaults to two days', await createEvents({ db, now: () => T0 + 3 * DAY }).purge() === 0);
  let threw = false;
  try { await createEvents({ db }).record({ name: 'page_view' }); } catch (e) { threw = /secret/.test(e.message); }
  check('counting without a secret is refused', threw);
}

// Accounts: counted from the users table and published as a metric with no dimension.
async function accounts(db) {
  const out = [], ev = createEvents({ db, emit: l => out.push(JSON.parse(l)), now: () => T0 });
  check('no accounts: the count is 0 and is published', await ev.countUsers() === 0 && out.length === 1 && out[0].Users === 0 && !('Event' in out[0]));
  await db.insert(T.users).values([{ id: '11111111-1111-4111-8111-111111111111' }, { id: '22222222-2222-4222-8222-222222222222' }]);
  check('two accounts: the count is 2', await ev.countUsers() === 2 && out[1].Users === 2 && out[1]._aws.Timestamp === T0);
  check('the metric is named Users, in the usage namespace, with no dimension', out[1]._aws.CloudWatchMetrics[0].Metrics[0].Name === 'Users' && JSON.stringify(out[1]._aws.CloudWatchMetrics[0].Dimensions) === '[[]]' && out[1]._aws.CloudWatchMetrics[0].Namespace === 'EmePlanner/Usage');
}

// The route: an allowlisted name is counted, anything else is refused, and no events object still answers.
async function route() {
  const seen = [];
  const mk = events => createApi({ authorise: async () => { throw new Error('no sign-in needed'); }, qrz: {}, iono: async () => ({}), events });
  const req = (body, headers) => ({ method: 'POST', path: '/api/event', query: new URLSearchParams(), headers: Object.assign({ 'user-agent': 'UA' }, headers), json: async () => body });
  const api = mk({ record: async e => { seen.push(e); } });
  const r = await api(req({ name: 'page_view' }, { 'cloudfront-viewer-address': '203.0.113.9:5000' }));
  check('POST /api/event needs no sign-in and answers 202', r.status === 202 && r.body.ok === true);
  check('the counter gets the name, the address without its port and the browser', seen.length === 1 && seen[0].name === 'page_view' && seen[0].addr === '203.0.113.9' && seen[0].ua === 'UA');
  const code = await api(req({ name: 'nope' })).then(() => 0, e => e.status);
  check('an unknown event is refused with 400 and not counted', code === 400 && seen.length === 1);
  check('without a counter (local server) the event is accepted and discarded', (await mk(null)(req({ name: 'page_view' }))).status === 202);
}

async function main() {
  const { db, migrate, close } = createDb({ driver: 'pglite' });
  await migrate();
  await purging(db, await counting(db));
  await accounts(db);
  await route();
  await close();
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
