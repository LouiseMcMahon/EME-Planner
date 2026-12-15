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

  const BUTTON_TEXT = { none: '', unknown: '', signin: '☁ Sign in to backend', guest: '☁ Not saved: sign in', pending: '☁ Saving…', synced: '☁ Synced',
    offline: '☁ Offline — changes queued', error: '☁ Sync error' };
  const BUTTON_HINT = { token: ' Click to sync now; shift-click to sign out.', session: ' Click for your account.', guest: ' Click to sign in or create an account.' };
  // Whether to show a plain "Sign out" button beside the sync button: only on the hosted app, and only for someone who is signed in (not a guest).
  const showSignOut = (status, mode) => mode === 'session' && ['pending', 'synced', 'offline', 'error'].includes(status);
  // The sync button: view = { hidden, text, className, title }. lastText is the time of the last sync, already formatted ('' when never).
  function buttonView(status, { mode, lastText, detail }) {
    const hint = status === 'guest' ? BUTTON_HINT.guest : BUTTON_HINT[mode === 'session' ? 'session' : 'token'];
    return { hidden: status === 'none' || status === 'unknown', text: BUTTON_TEXT[status] || '', className: 'syncbtn ' + status,
      title: (lastText ? 'Last synced ' + lastText + '.' : '') + (detail ? ' ' + detail : '') + hint };
  }

  // The guest banner and the messages after coming back from sign-in (#signin=denied|expired|failed).
  const TEXT = {
    guestBanner: 'Not saved to an account: if you clear this browser, your sites and obstruction profiles are lost. Create an account to keep them.',
    guestLink: 'Sign in or create an account',
    guestDismiss: 'Hide',
    signOutButton: 'Sign out',
    deletePrompt: 'Delete your account?\n\nThis permanently deletes your saved sites, obstruction profiles, scans, photos and QRZ login from the server. It cannot be undone.',
    qrzNeedBoth: 'Enter your QRZ username and password.',
    qrzSaved: 'Saved. The password is not shown again.',
    qrzRemoved: 'Removed.',
    deleteFailed: 'Could not delete the account. Nothing was changed; try again.',
  };
  const SIGNIN_MESSAGES = { denied: 'Sign-in was cancelled.', expired: 'That sign-in took too long or was already used. Please try again.', failed: 'Sign-in did not work. Please try again.',
    ended: 'Your sign-in has expired, so the sites and obstruction profiles kept in this browser were removed. Sign in again to get them back.' };
  // Someone who was signed in on this browser and no longer is (the session ran out and could not be renewed): their saved copy must go, so the page
  // does not look as if it were still theirs. A guest, who never signed in, keeps theirs.
  const sessionEnded = ({ mode, wasSignedIn, signedInNow }) => mode === 'session' && !!wasSignedIn && !signedInNow;
  const signinMessage = hash => { const m = /signin=(denied|expired|failed|ended)/.exec(String(hash)); return m ? SIGNIN_MESSAGES[m[1]] : null; };

  const qrzStatusText = configured => (configured ? 'Your QRZ login is saved. Callsign lookups use it.' : 'No QRZ login saved. Add your own to look up callsigns.');
  const qrzFormError = (u, p) => (String(u || '').trim() && p ? null : TEXT.qrzNeedBoth);
  const failureText = (r, what) => (r && r.json && r.json.error) || what + ' (HTTP ' + (r ? r.status : '?') + ').';

  const api = { modeFromPing, requestHeaders, startState, meAction, shouldRefresh, statusOn401, sessionEnded, pullPlan, buttonView, showSignOut, TEXT,
    signinMessage, qrzStatusText, qrzFormError, failureText };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AuthFlow = api;
})(globalThis);
