/* Sign-in and saving, with no page in it (no document, no window, no fetch): which kind of backend this is, what headers a request carries, what the
 * sync button and the guest banner say, and what to do with this browser's data once someone signs in. js/sync.js reads the page and the network,
 * calls these, and draws or sends what comes back.
 *   Backends: 'none' (static hosting), 'token' (the local server: one shared access token) or 'session' (the hosted app: sign-in with cookies).
 *   In 'session' mode, someone who has not signed in is a guest: everything works and is kept in this browser only. */
(function (root) {
  'use strict';

  // The kind of backend, from the reply to GET api/ping.
  const modeFromPing = j => (!j || j.service !== 'eme-planner' ? 'none' : (j.auth === 'session' ? 'session' : 'token'));

  // Headers for every request to the backend. A session request carries X-EME-Request (a page of another site cannot add it); the cookies go by themselves.
  function requestHeaders({ mode, token, sandbox }) {
    const h = {};
    if (mode === 'session') h['X-EME-Request'] = '1'; else if (mode === 'token' && token) h.Authorization = 'Bearer ' + token;
    if (sandbox) h['X-EME-Sandbox'] = '1';
    return h;
  }

  // At start-up: can this page sync, and if not, why (the status to show)? me is the reply of GET auth/me (session mode only).
  function startState({ mode, token, me }) {
    if (mode === 'none') return { sync: false, status: 'none' };
    if (mode === 'token') return token ? { sync: true, status: null } : { sync: false, status: 'signin' };
    return me && me.signedIn ? { sync: true, status: null } : { sync: false, status: 'guest' };
  }
  // What to do after asking who is signed in: carry on, try to renew the session once, or carry on as a guest.
  const meAction = me => (me && me.signedIn ? 'ready' : (me && me.canRefresh ? 'refresh' : 'guest'));
  // A 401 in session mode may only mean the 15-minute access cookie ran out: renew once, then try again.
  const shouldRefresh = ({ mode, status, tried }) => mode === 'session' && status === 401 && !tried;
  const statusOn401 = mode => (mode === 'session' ? 'guest' : 'signin');

  // What to do with the server's saved state compared with this browser's: 'push' (send ours: the server has nothing yet, or only we have changes),
  // 'resolve' (both have different changes: ask), 'take' (use the server's) or 'synced'. This is also what happens to a guest's work on first sign-in.
  // changed: the page must reload to show what was taken.
  function pullPlan({ remoteRev, localRev, dirty, hasLocal, differs }) {
    if (remoteRev === 0) return { action: hasLocal ? 'push' : 'synced', changed: false };
    if (remoteRev > localRev) {
      if (hasLocal && differs && (dirty || localRev === 0)) return { action: 'resolve', changed: false };
      return { action: 'take', changed: !hasLocal || differs };
    }
    return { action: dirty ? 'push' : 'synced', changed: false };
  }

  // The words for each sync status. They are shown in the account panel and as the tooltip of the menu button; there is no separate sync box any more.
  const BUTTON_TEXT = { none: '', unknown: '', signin: '☁ Sign in to backend', guest: '☁ Not saved: sign in', pending: '☁ Saving…', synced: '☁ Synced',
    offline: '☁ Offline — changes queued', error: '☁ Sync error' };
  // The statuses someone who is signed in can be in (a guest or someone yet to sign in is in neither).
  const isSignedIn = status => ['pending', 'synced', 'offline', 'error'].includes(status);
  // What the account menu adds to the page's own links: [{ id, text }]. A signed-in person gets Account and Sign out; anyone else gets Sign in (nothing when there is no backend).
  function menuItems({ mode, status }) {
    if (isSignedIn(status)) return [{ id: 'menuAccount', text: 'Account' }, { id: 'menuSignOut', text: TEXT.signOutButton }];
    if (status === 'guest' || status === 'signin') return [{ id: 'menuSignIn', text: mode === 'session' ? TEXT.guestLink : 'Sign in to backend' }];
    return [];
  }
  // The menu button's label (the callsign once there is one) and its tooltip: the sync status, when it last synced (lastText, '' when never) and any detail.
  const menuLabel = callsign => '☰ ' + (callsign || 'Menu');
  const menuTitle = (status, { lastText, detail }) => [BUTTON_TEXT[status] || '', lastText ? 'Last synced ' + lastText + '.' : '', detail || ''].filter(Boolean).join(' ');
  // What the account panel offers: the hosted app also has the email, the QRZ login and account deletion; the local server's QRZ login lives in its own files.
  const accountView = ({ mode, email }) => ({ who: mode === 'session' ? 'Signed in as ' + (email || '') : 'Signed in to the local server.', qrz: mode === 'session', remove: mode === 'session' });

  // A callsign as typed: letters and digits, with an optional prefix or suffix after a slash (the same shape the server accepts). Blank is fine (no callsign).
  const CALLSIGN = /^[A-Z0-9]{1,4}\/?[A-Z0-9]{1,8}(\/[A-Z0-9]{1,4})?$/;
  const normCallsign = v => String(v || '').trim().toUpperCase();
  const callsignError = v => { const c = normCallsign(v); return c === '' || (c.length <= 15 && CALLSIGN.test(c)) ? null : TEXT.callsignBad; };

  // The guest banner and the messages after coming back from sign-in (#signin=denied|expired|failed).
  const TEXT = {
    guestBanner: 'Not saved to an account: if you clear this browser, your sites and obstruction profiles are lost. Create an account to keep them.',
    guestLink: 'Sign in or create an account',
    guestDismiss: 'Hide',
    signOutButton: 'Sign out',
    callsignBad: 'That does not look like a callsign (letters and digits, e.g. G4ABC or SM5/G4ABC).',
    callsignSaved: 'Callsign saved.',
    deletePrompt: 'Delete your account?\n\nThis permanently deletes your saved sites, obstruction profiles, scans, photos and QRZ login from the server. It cannot be undone.',
    qrzNeedBoth: 'Enter your QRZ username and password.',
    qrzSaved: 'Saved. The password is not shown again.',
    qrzRemoved: 'Removed.',
    deleteFailed: 'Could not delete the account. Nothing was changed; try again.',
  };
  const SIGNIN_MESSAGES = { denied: 'Sign-in was cancelled.', expired: 'That sign-in took too long or was already used. Please try again.', failed: 'Sign-in did not work. Please try again.',
    ended: 'You have been signed out. Sign in again to carry on.' };
  // Someone who was signed in on this browser and no longer is (the session ran out and could not be renewed): their saved copy must go, so the page
  // does not look as if it were still theirs. A guest, who never signed in, keeps theirs.
  const sessionEnded = ({ mode, wasSignedIn, signedInNow }) => mode === 'session' && !!wasSignedIn && !signedInNow;
  const signinMessage = hash => { const m = /signin=(denied|expired|failed|ended)/.exec(String(hash)); return m ? SIGNIN_MESSAGES[m[1]] : null; };

  const qrzStatusText = configured => (configured ? 'Your QRZ login is saved. Callsign lookups use it.' : 'No QRZ login saved. Add your own to look up callsigns.');
  const qrzFormError = (u, p) => (String(u || '').trim() && p ? null : TEXT.qrzNeedBoth);
  const failureText = (r, what) => (r && r.json && r.json.error) || what + ' (HTTP ' + (r ? r.status : '?') + ').';

  const api = { modeFromPing, requestHeaders, startState, meAction, shouldRefresh, statusOn401, sessionEnded, pullPlan, isSignedIn, menuItems, menuLabel, menuTitle,
    accountView, normCallsign, callsignError, TEXT, signinMessage, qrzStatusText, qrzFormError, failureText };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AuthFlow = api;
})(globalThis);
