// js/qrlogin.js: can this device scan, what the QR card says, the address in the QR code, and the QR grid itself (with the real vendored library).
const crypto = require('crypto');
const Q = require('../js/qrlogin.js'), lib = require('../js/qrcode-lib.js'), T = Q.TEXT;
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the wording (every line is used by the page, so none may be empty, and a change to any of it is a deliberate one) ----
check('every text is there', Object.values(T).every(t => typeof t === 'string' && t.length > 10 || t === 'Cancel'));
const wording = crypto.createHash('sha256').update(JSON.stringify(T)).digest('hex');
check('the wording is as last reviewed', wording === '1d930413b2d11a61029bb64819f69dd3a22c6ea12fb5eea7ffed626c92c5b318', wording);

// ---- sensors ----
check('a reading needs a real alpha and beta (a computer sends one with nothing in it)', Q.isReading({ alpha: 0, beta: 0 }) && Q.isReading({ alpha: 10.5, beta: -3 }) && !Q.isReading({ alpha: null, beta: null }) &&
  !Q.isReading({ alpha: 1, beta: null }) && !Q.isReading({ alpha: null, beta: 1 }) && !Q.isReading({ alpha: undefined, beta: 1 }) && !Q.isReading({ alpha: 1 }) && !Q.isReading(null) && !Q.isReading(undefined));
check('motion sensors: iOS (asks permission) or a real reading', Q.motionAvailable({ asksPermission: true, gotReading: false }) === true && Q.motionAvailable({ asksPermission: false, gotReading: true }) === true &&
  Q.motionAvailable({ asksPermission: false, gotReading: false }) === false && Q.motionAvailable({}) === false);
check('camera: needs the API, and a video input when the list is known', Q.cameraAvailable({ hasApi: true, kinds: ['audioinput', 'videoinput'] }) === true && Q.cameraAvailable({ hasApi: true, kinds: ['audioinput'] }) === false &&
  Q.cameraAvailable({ hasApi: true, kinds: [] }) === false && Q.cameraAvailable({ hasApi: true, kinds: null }) === true && Q.cameraAvailable({ hasApi: true }) === true && Q.cameraAvailable({ hasApi: false, kinds: ['videoinput'] }) === false);
check('verdict: both -> ok', eq(Q.sensorVerdict({ camera: true, motion: true, secure: true }), { ok: true, text: T.ok }));
check('verdict: a computer (neither) is told to use a phone or tablet', eq(Q.sensorVerdict({ camera: false, motion: false, secure: true }), { ok: false, text: T.noBoth + T.needPhone }));
check('verdict: a webcam but no motion sensors (a laptop)', eq(Q.sensorVerdict({ camera: true, motion: false, secure: true }), { ok: false, text: T.noMotion + T.needPhone }));
check('verdict: motion but no camera', eq(Q.sensorVerdict({ camera: false, motion: true, secure: true }), { ok: false, text: T.noCamera + T.needPhone }));
check('verdict: a page that is not secure is not judged here', eq(Q.sensorVerdict({ camera: false, motion: false, secure: false }), { ok: true, text: T.ok }) && Q.sensorVerdict({ camera: false, motion: false }).ok === false);
check('the words say phone or tablet and QR code', /phone or tablet/.test(T.needPhone) && /QR code/.test(T.needPhone));

// ---- the card ----
const yes = { ok: true }, no = { ok: false };
const view = (mode, status, sensors) => Q.cardView({ mode, status, sensors });
check('card: waits while the sensors or the sign-in state are not known', view('session', 'synced', null).kind === 'wait' && view('session', 'unknown', yes).kind === 'wait' && view('session', 'synced', null).text === '');
check('card: signed in -> offers the QR code, with the wording for this device', eq(view('session', 'synced', yes), { kind: 'offer', link: null, text: T.offerOk }) && eq(view('session', 'synced', no), { kind: 'offer', link: null, text: T.offerBlocked }));
for (const s of ['pending', 'offline', 'error']) check('card: status ' + s + ' still offers it', view('session', s, yes).kind === 'offer');
check('card: a guest is asked to sign in or create an account, with the link', eq(view('session', 'guest', no), { kind: 'signin', link: { href: 'auth/login', text: T.signInLink }, text: T.signinBlocked }) && eq(view('session', 'guest', yes), { kind: 'signin', link: { href: 'auth/login', text: T.signInLink }, text: T.signinOk }));
check('card: on the local server, not signed in -> asked to sign in to the backend, no link', eq(view('token', 'signin', no), { kind: 'signin', link: null, text: T.tokenBlocked }) && eq(view('token', 'signin', yes), { kind: 'signin', link: null, text: T.tokenOk }));
check('card: with no backend, only a device that cannot scan gets a note', eq(view('none', 'none', no), { kind: 'none', text: T.noBackend, link: null }) && eq(view('none', 'none', yes), { kind: 'none', text: '', link: null }));

// ---- the address and the phone ----
const CODE = 'AbCdEfGhIjKlMnOpQrStUv';
check('address (hosted): the page without its query or hash, then #handoff=code', Q.handoffUrl({ href: 'https://x.test/scan.html?sandbox=1#old', mode: 'session', code: CODE, token: 'T' }) === 'https://x.test/scan.html#handoff=' + CODE);
check('address (local server): #token=', Q.handoffUrl({ href: 'http://h:8788/scan.html', mode: 'token', code: CODE, token: 'a b' }) === 'http://h:8788/scan.html#token=a%20b');
check('the code is read from the link', Q.codeFromHash('#handoff=' + CODE) === CODE && Q.codeFromHash('#a=1&handoff=' + CODE) === CODE && Q.codeFromHash('#handoff=' + CODE + '&b=2') === CODE && Q.codeFromHash('handoff=' + CODE) === CODE);
check('anything else is no code', [ '', '#', '#handoff=', '#handoff=short', '#handoff=' + CODE + 'x', '#xhandoff=' + CODE, '#handoff=' + CODE.slice(0, 21) + '!', undefined, null].every(h => Q.codeFromHash(h) === null));
check('phone: a code and not signed in -> ask; signed in -> tidy; no code -> nothing', Q.phonePlan({ hash: '#handoff=' + CODE, signedIn: false }) === 'confirm' && Q.phonePlan({ hash: '#handoff=' + CODE, signedIn: true }) === 'tidy' &&
  Q.phonePlan({ hash: '', signedIn: false }) === 'none' && Q.phonePlan({ hash: '#token=abc', signedIn: true }) === 'none');
check('the countdown', Q.secondsLeft(10500, 10000) === 1 && Q.secondsLeft(10000, 10000) === 0 && Q.secondsLeft(9000, 10000) === 0 && Q.secondsLeft(130000, 10000) === 120);
check('countdown text', Q.countdownText(105) === 'Valid for 1:45 more. After that, show a new one.' && Q.countdownText(5).startsWith('Valid for 0:05 ') && Q.countdownText(120).startsWith('Valid for 2:00 '));
check('the hint says what the code gives', Q.qrHint('session') === T.hintSession && Q.qrHint('token') === T.hintToken && /2 minutes/.test(T.hintSession) && /token/.test(T.hintToken));
check('a made code', eq(Q.madeCode({ ok: true, json: { code: CODE, expiresIn: 120 } }), { ok: true, code: CODE, expiresIn: 120 }));
check('a failed code gives the message', [null, { ok: false, json: { code: CODE } }, { ok: true, json: null }, { ok: true, json: {} }].every(r => eq(Q.madeCode(r), { ok: false, text: T.couldNotMake })));

// ---- the QR grid ----
const url = 'https://pr-3.preview.emeplanner.com/scan.html#handoff=' + CODE, m = Q.matrix(lib, url), n = m.length;
const finder = (r0, c0) => { const w = [1, 1, 1, 1, 1, 1, 1]; return [0, 6].every(i => w.every((_, j) => m[r0 + i][c0 + j] && m[r0 + j][c0 + i])) && !m[r0 + 1][c0 + 1] && m[r0 + 3][c0 + 3]; };
check('QR grid: square, 4n+17 squares a side', n === 37 && m.every(row => row.length === n) && (n - 17) % 4 === 0);
check('QR grid: the three corner finder patterns', finder(0, 0) && finder(0, n - 7) && finder(n - 7, 0));
check('QR grid: same text, same grid; other text, other grid', eq(Q.matrix(lib, url), m) && !eq(Q.matrix(lib, url + 'x'), m));
check('QR grid: pinned (error correction M, byte mode)', crypto.createHash('sha256').update(m.map(r => r.map(d => (d ? 1 : 0)).join('')).join('\n')).digest('hex') === 'ca436adaae751e737966254a55c1ffe4f7d4e517d0389fce8f070084a726b69e', crypto.createHash('sha256').update(m.map(r => r.map(d => (d ? 1 : 0)).join('')).join('\n')).digest('hex'));
check('QR grid: a longer text needs a bigger grid', Q.matrix(lib, url + 'x'.repeat(100)).length > n);
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All QR login tests passed');
