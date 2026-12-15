// Tests for js/authflow.js: which backend this is, what a request carries, what the button and banner say, and what happens to a guest's data on sign-in.
// Run: node test/authflow-test.js
const AF = require('../js/authflow.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (name, got, want) => check(name, same(got, want), JSON.stringify(got));

// ---- which backend ----
eq('mode: no reply or another service means no backend', [AF.modeFromPing(null), AF.modeFromPing(undefined), AF.modeFromPing({}), AF.modeFromPing({ service: 'other', auth: 'session' })], ['none', 'none', 'none', 'none']);
eq('mode: the local server has a shared token', [AF.modeFromPing({ service: 'eme-planner' }), AF.modeFromPing({ service: 'eme-planner', auth: 'token' })], ['token', 'token']);
eq('mode: the hosted app signs in with a session', AF.modeFromPing({ service: 'eme-planner', auth: 'session' }), 'session');

// ---- request headers ----
eq('headers: token mode sends the bearer token', AF.requestHeaders({ mode: 'token', token: 'abc', sandbox: false }), { Authorization: 'Bearer abc' });
eq('headers: token mode without a token sends none', AF.requestHeaders({ mode: 'token', token: '', sandbox: false }), {});
eq('headers: session mode sends the CSRF header and never a token', AF.requestHeaders({ mode: 'session', token: 'abc', sandbox: false }), { 'X-EME-Request': '1' });
eq('headers: the sandbox flag adds its header in both modes', [AF.requestHeaders({ mode: 'token', token: 'abc', sandbox: true }), AF.requestHeaders({ mode: 'session', sandbox: true })],
  [{ Authorization: 'Bearer abc', 'X-EME-Sandbox': '1' }, { 'X-EME-Request': '1', 'X-EME-Sandbox': '1' }]);
eq('headers: no mode means no headers', AF.requestHeaders({ mode: 'none', token: 'abc', sandbox: false }), {});

// ---- start-up ----
eq('start: no backend', AF.startState({ mode: 'none', token: 'x', me: { signedIn: true } }), { sync: false, status: 'none' });
eq('start: local server with and without a token', [AF.startState({ mode: 'token', token: 'x' }), AF.startState({ mode: 'token', token: '' })], [{ sync: true, status: null }, { sync: false, status: 'signin' }]);
eq('start: hosted app, signed in', AF.startState({ mode: 'session', token: '', me: { signedIn: true } }), { sync: true, status: null });
eq('start: hosted app, not signed in (or no answer) is a guest', [AF.startState({ mode: 'session', me: { signedIn: false } }), AF.startState({ mode: 'session', me: null }), AF.startState({ mode: 'session' })],
  [{ sync: false, status: 'guest' }, { sync: false, status: 'guest' }, { sync: false, status: 'guest' }]);
eq('me: signed in, renewable, or a guest', [AF.meAction({ signedIn: true, canRefresh: true }), AF.meAction({ signedIn: false, canRefresh: true }), AF.meAction({ signedIn: false, canRefresh: false }), AF.meAction(null), AF.meAction({})], ['ready', 'refresh', 'guest', 'guest', 'guest']);
check('renew only a first 401 in session mode', AF.shouldRefresh({ mode: 'session', status: 401, tried: false }) === true && AF.shouldRefresh({ mode: 'session', status: 401, tried: true }) === false
  && AF.shouldRefresh({ mode: 'token', status: 401, tried: false }) === false && AF.shouldRefresh({ mode: 'session', status: 403, tried: false }) === false && AF.shouldRefresh({ mode: 'session', status: 200, tried: false }) === false);
eq('after a failed renewal: guest, or sign in with a token', [AF.statusOn401('session'), AF.statusOn401('token')], ['guest', 'signin']);

// ---- what to do with the server's state ----
const P = o => AF.pullPlan(Object.assign({ remoteRev: 0, localRev: 0, dirty: false, hasLocal: false, differs: false }, o));
eq('plan: the server has nothing: send ours if we have any (a guest signing in for the first time)', [P({ hasLocal: true }), P({ hasLocal: true, dirty: true, localRev: 3 })], [{ action: 'push', changed: false }, { action: 'push', changed: false }]);
eq('plan: the server has nothing and neither have we', P({}), { action: 'synced', changed: false });
eq('plan: the server is newer and we have nothing: take it and reload', P({ remoteRev: 2 }), { action: 'take', changed: true });
eq('plan: the server is newer, ours is the same: take it without reloading', P({ remoteRev: 2, hasLocal: true, differs: false }), { action: 'take', changed: false });
eq('plan: the server is newer, ours differs but is nothing to keep: take it and reload', P({ remoteRev: 2, localRev: 1, hasLocal: true, differs: true }), { action: 'take', changed: true });
eq('plan: the server is newer, ours differs and was never synced (a guest with work): ask', P({ remoteRev: 2, localRev: 0, hasLocal: true, differs: true }), { action: 'resolve', changed: false });
eq('plan: the server is newer, ours differs and has unsynced changes: ask', P({ remoteRev: 2, localRev: 1, hasLocal: true, differs: true, dirty: true }), { action: 'resolve', changed: false });
eq('plan: the server is newer, only the dirty flag is set but nothing differs: take it', P({ remoteRev: 2, localRev: 1, hasLocal: true, differs: false, dirty: true }), { action: 'take', changed: false });
eq('plan: same revision: send unsynced changes, otherwise nothing to do', [P({ remoteRev: 2, localRev: 2, dirty: true, hasLocal: true }), P({ remoteRev: 2, localRev: 2 }), P({ remoteRev: 1, localRev: 2, dirty: true }), P({ remoteRev: 1, localRev: 2 })],
  [{ action: 'push', changed: false }, { action: 'synced', changed: false }, { action: 'push', changed: false }, { action: 'synced', changed: false }]);

// ---- the account menu ----
const statuses = ['none', 'unknown', 'signin', 'guest', 'pending', 'synced', 'offline', 'error'];
eq('signed in: only while saving, synced, offline or in error', statuses.map(AF.isSignedIn), [false, false, false, false, true, true, true, true]);
const account = [{ id: 'menuAccount', text: 'Account' }, { id: 'menuSignOut', text: 'Sign out' }];
eq('menu: a signed-in person gets Account and Sign out, on the hosted app and the local server', [AF.menuItems({ mode: 'session', status: 'synced' }), AF.menuItems({ mode: 'token', status: 'error' }), AF.menuItems({ mode: 'session', status: 'pending' }), AF.menuItems({ mode: 'session', status: 'offline' })],
  [account, account, account, account]);
eq('menu: a guest on the hosted app is offered sign-in', AF.menuItems({ mode: 'session', status: 'guest' }), [{ id: 'menuSignIn', text: 'Sign in or create an account' }]);
eq('menu: the local server without a token is offered sign-in to the backend', AF.menuItems({ mode: 'token', status: 'signin' }), [{ id: 'menuSignIn', text: 'Sign in to backend' }]);
eq('menu: nothing to add with no backend, or before the status is known', [AF.menuItems({ mode: 'none', status: 'none' }), AF.menuItems({ mode: 'session', status: 'unknown' })], [[], []]);
eq('menu tooltip: the words for every status', statuses.map(s => AF.menuTitle(s, { lastText: '' })), ['', '', '☁ Sign in to backend', '☁ Not saved: sign in', '☁ Saving…', '☁ Synced', '☁ Offline — changes queued', '☁ Sync error']);
eq('menu button: the callsign, or the word Menu', [AF.menuLabel('G4ABC'), AF.menuLabel(''), AF.menuLabel(undefined)], ['☰ G4ABC', '☰ Menu', '☰ Menu']);
eq('menu tooltip: the status, when it last synced, and any detail', [AF.menuTitle('synced', { lastText: '1/2/2026, 10:00:00', detail: '' }), AF.menuTitle('error', { lastText: '', detail: 'HTTP 500' }), AF.menuTitle('error', { lastText: 'now', detail: 'x' }),
  AF.menuTitle('guest', { lastText: '', detail: '' }), AF.menuTitle('weird', { lastText: '' })], ['☁ Synced Last synced 1/2/2026, 10:00:00.', '☁ Sync error HTTP 500', '☁ Sync error Last synced now. x', '☁ Not saved: sign in', '']);
eq('account panel: the hosted app shows the email, the QRZ login and deletion; the local server does not', [AF.accountView({ mode: 'session', email: 'a@b.c' }), AF.accountView({ mode: 'token' }), AF.accountView({ mode: 'session' })],
  [{ who: 'Signed in as a@b.c', qrz: true, remove: true }, { who: 'Signed in to the local server.', qrz: false, remove: false }, { who: 'Signed in as ', qrz: true, remove: true }]);
eq('callsign: tidied to capitals', [AF.normCallsign(' g4abc '), AF.normCallsign(null), AF.normCallsign(undefined)], ['G4ABC', '', '']);
eq('callsign: blank, plain, with a prefix or a suffix are fine', ['', '  ', null, 'G4ABC', 'sm5/g4abc', 'G4ABC/P', 'G4ABC/PORT', 'W1AW'].map(AF.callsignError), [null, null, null, null, null, null, null, null]);
eq('callsign: spaces, symbols and over-long text are refused', ['G4 ABC', 'G4ABC!', '/', 'ABCDEFGHIJKLMNOP', 'ABCDE12345678/ABCD'].map(AF.callsignError), Array(5).fill(AF.TEXT.callsignBad));
eq('callsign: the longest accepted is 15 characters', [AF.callsignError('ABCD/ABCDEFGH/AB'), AF.callsignError('ABCD/ABCDEFGH/A')], [AF.TEXT.callsignBad, null]);

// ---- wording ----
eq('texts', AF.TEXT, {
  guestBanner: 'Not saved to an account: if you clear this browser, your sites and obstruction profiles are lost. Create an account to keep them.',
  guestLink: 'Sign in or create an account', guestDismiss: 'Hide',
  signOutButton: 'Sign out',
  callsignBad: 'That does not look like a callsign (letters and digits, e.g. G4ABC or SM5/G4ABC).', callsignSaved: 'Callsign saved.',
  deletePrompt: 'Delete your account?\n\nThis permanently deletes your saved sites, obstruction profiles, scans, photos and QRZ login from the server. It cannot be undone.',
  qrzNeedBoth: 'Enter your QRZ username and password.', qrzSaved: 'Saved. The password is not shown again.', qrzRemoved: 'Removed.',
  deleteFailed: 'Could not delete the account. Nothing was changed; try again.' });
eq('sign-in messages', [AF.signinMessage('#signin=denied'), AF.signinMessage('#signin=expired'), AF.signinMessage('#signin=failed'), AF.signinMessage('#signin=other'), AF.signinMessage(''), AF.signinMessage(undefined), AF.signinMessage('#x')],
  ['Sign-in was cancelled.', 'That sign-in took too long or was already used. Please try again.', 'Sign-in did not work. Please try again.', null, null, null, null]);
eq('after the sign-in has ended, a message says what was removed and what to do', AF.signinMessage('#signin=ended'),
  'You have been signed out. Sign in again to carry on.');
eq('session ended: only for someone who was signed in on this hosted app and no longer is', [
  AF.sessionEnded({ mode: 'session', wasSignedIn: '1', signedInNow: false }),   // expired: remove the copy
  AF.sessionEnded({ mode: 'session', wasSignedIn: '1', signedInNow: true }),    // still signed in
  AF.sessionEnded({ mode: 'session', wasSignedIn: null, signedInNow: false }),  // a guest keeps their work
  AF.sessionEnded({ mode: 'token', wasSignedIn: '1', signedInNow: false }),     // the local server has its own token
  AF.sessionEnded({ mode: 'none', wasSignedIn: '1', signedInNow: false })], [true, false, false, false, false]);
eq('QRZ status wording', [AF.qrzStatusText(true), AF.qrzStatusText(false)], ['Your QRZ login is saved. Callsign lookups use it.', 'No QRZ login saved. Add your own to look up callsigns.']);
eq('QRZ form: both fields needed, spaces alone do not count', [AF.qrzFormError('ann', 'pw'), AF.qrzFormError('', 'pw'), AF.qrzFormError('  ', 'pw'), AF.qrzFormError('ann', ''), AF.qrzFormError(null, null), AF.qrzFormError(undefined, 'p')],
  [null, AF.TEXT.qrzNeedBoth, AF.TEXT.qrzNeedBoth, AF.TEXT.qrzNeedBoth, AF.TEXT.qrzNeedBoth, AF.TEXT.qrzNeedBoth]);
eq('failure text: the server\'s own message, or the HTTP status', [AF.failureText({ status: 400, json: { error: 'QRZ refused this login' } }, 'Could not save'), AF.failureText({ status: 502, json: null }, 'Could not save'),
  AF.failureText({ status: 500, json: {} }, 'Could not remove'), AF.failureText(null, 'Could not save')], ['QRZ refused this login', 'Could not save (HTTP 502).', 'Could not remove (HTTP 500).', 'Could not save (HTTP ?).']);

if (fails) { console.log(fails + ' FAILED'); process.exit(1); } else console.log('All sign-in logic tests passed');
