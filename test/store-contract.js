// The behaviour every dataset store must have (server/store-fs.js now, the SQL store for the hosted version later).
// runContract(check, a, b): a and b are two independent datasets (the real one and the sandbox locally; two users in SQL).
// Not a test file on its own (no -test.js suffix): store-*-test.js files call it.
const scan = (id, el) => ({ id, createdAt: new Date(Date.UTC(2026, 0, 1) + el * 1000).toISOString(), label: 'scan ' + id, source: 'scan', bin: 30, el: new Array(12).fill(el),
  ty: null, dp: null, tq: null, photo: null, lat: 52, lon: -1, meta: null });
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function stateContract(check, a) {
  let s = await a.getState();
  check('empty state is rev 0 with no data', s.rev === 0 && s.data === null && s.updatedAt === null);
  let r = await a.putState(0, { lat: 52 });
  check('first save gives rev 1 and a time', r.rev === 1 && typeof r.updatedAt === 'string' && !r.conflict);
  r = await a.putState(0, { lat: 1 });
  check('stale revision is a conflict carrying the current state', !!r.conflict && r.conflict.rev === 1 && r.conflict.data.lat === 52);
  r = await a.putState(1, { lat: 53, sites: [{ id: 'x' }] });
  s = await a.getState();
  check('second save gives rev 2 and round-trips the data', r.rev === 2 && s.rev === 2 && JSON.stringify(s.data) === JSON.stringify({ lat: 53, sites: [{ id: 'x' }] }));
}

async function scanContract(check, a) {
  check('no scans at first', (await a.scanCount()) === 0 && (await a.listScans()).length === 0);
  await a.addScan(scan('s1', 3)); await a.addScan(scan('s2', 5));
  const list = await a.listScans();
  check('scans listed and counted', (await a.scanCount()) === 2 && list.length === 2 && list.every(x => Array.isArray(x.el) && x.el.length === 12));
  const got = await a.getScan('s2');
  check('scan read back whole', JSON.stringify(got) === JSON.stringify(scan('s2', 5)));
  check('missing scan is null', (await a.getScan('nope')) === null);
  await a.deleteScan('s1');
  check('deleted scan gone from read, list and count', (await a.getScan('s1')) === null && (await a.listScans()).length === 1 && (await a.scanCount()) === 1);
}

async function photoContract(check, a) {
  check('no photo at first', !(await a.hasPhoto('p1')) && (await a.photoCount()) === 0);
  await a.putPhoto('p1', jpg);
  check('photo stored and counted', (await a.hasPhoto('p1')) && (await a.photoCount()) === 1);
  check('photo bytes round trip', Buffer.from(await a.getPhoto('p1')).equals(jpg));
  await a.putPhoto('p1', Buffer.concat([jpg, jpg]));
  check('replacing a photo keeps one copy', (await a.photoCount()) === 1 && (await a.getPhoto('p1')).length === jpg.length * 2);
  await a.deletePhoto('p1');
  check('deleted photo gone', !(await a.hasPhoto('p1')) && (await a.photoCount()) === 0);
}

async function shareContract(check, a, b) {
  check('no share at first', (await a.getShare()) === null);
  const s1 = await a.putShare({ label: 'M7NHD', bands: [144, 432] });
  check('a share gets a 22-character code and the options', /^[A-Za-z0-9_-]{22}$/.test(s1.code) && s1.label === 'M7NHD' && s1.bands.join() === '144,432' && !!s1.createdAt && !!s1.updatedAt);
  check('the share reads back the same', JSON.stringify(await a.getShare()) === JSON.stringify(s1));
  const s2 = await a.putShare({ label: 'Garden', bands: [1296] });
  check('saving again keeps the code and the first date but changes the options', s2.code === s1.code && s2.createdAt === s1.createdAt && s2.label === 'Garden' && s2.bands.join() === '1296');
  check('the other dataset has no share', (await b.getShare()) === null);
  const other = await b.putShare({ label: 'x', bands: [144] });
  check('each dataset has its own code', other.code !== s1.code);
  await b.deleteShare();
  check('stopping one share leaves the other', (await b.getShare()) === null && (await a.getShare()).code === s1.code);
  await a.deleteShare();
  check('stopping a share removes it', (await a.getShare()) === null);
  const s3 = await a.putShare({ label: 'again', bands: [144] });
  check('sharing again makes a new code', s3.code !== s1.code);
}

async function isolationContract(check, a, b) {
  await a.putState((await a.getState()).rev, { lat: 10 });
  await a.addScan(scan('only', 7)); await a.putPhoto('onlyp', jpg); await a.putShare({ label: 'only', bands: [144] });
  check('other dataset sees none of the state', (await b.getState()).rev === 0);
  check('other dataset sees none of the scans', (await b.getScan('only')) === null && (await b.scanCount()) === 0);
  check('other dataset sees none of the photos', !(await b.hasPhoto('onlyp')));
  await b.reset();
  check('resetting one dataset leaves the other alone', (await a.getScan('only')) !== null && (await a.hasPhoto('onlyp')) && (await a.getState()).data.lat === 10 && (await a.getShare()) !== null);
  await a.reset();
  check('reset empties a dataset, share included', (await a.getState()).rev === 0 && (await a.scanCount()) === 0 && (await a.photoCount()) === 0 && (await a.getShare()) === null);
}

async function runContract(check, a, b) {
  await stateContract(check, a);
  await scanContract(check, a);
  await photoContract(check, a);
  await shareContract(check, a, b);
  await isolationContract(check, a, b);
}
module.exports = { runContract };
