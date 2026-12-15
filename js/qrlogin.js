/* Scanning on a phone or tablet, with no page in it (no document, no window): can this device scan at all (camera and motion sensors), and if it cannot, or if
 * you would rather use your phone, the QR code that signs the phone in to the same account and opens the scanner. This file decides what the scan page's
 * "Scan on your phone" card says and shows, builds the address inside the QR code, and turns a QR code into a grid of dark and light squares. js/scan.js reads
 * the sensors and the page, calls these, and draws; js/sync.js talks to the server.
 *   mode: 'none' (static hosting), 'token' (the local server) or 'session' (the hosted app).   status: the sync status (js/authflow.js). */
(function (root) {
  'use strict';

  const TEXT = {
    checking: 'Checking this device\'s camera and motion sensors…',
    ok: 'Scanning works here: this device has a camera and motion sensors.',
    noMotion: 'This device has no motion sensors (most computers do not), so it cannot scan the skyline.',
    noCamera: 'This device has no camera, so it cannot scan the skyline.',
    noBoth: 'This device has no camera or motion sensors (most computers have neither), so it cannot scan the skyline.',
    needPhone: ' Scanning needs a phone or tablet: open this page there and sign in, or use the QR code below.',
    show: 'Show QR code',
    showNew: 'Show a new QR code',
    signInLink: 'Sign in or create an account',
    offerBlocked: 'Scan this QR code with your phone or tablet: it signs the phone in to your account and opens the scanner.',
    offerOk: 'Scan this QR code with another phone or tablet: it signs that device in to your account and opens the scanner.',
    signinBlocked: 'Sign in or create an account here, then scan the QR code with your phone or tablet. Or open this page on the phone or tablet and sign in there.',
    signinOk: 'To carry your sign-in to a phone or tablet with a QR code, sign in or create an account first.',
    tokenBlocked: 'Sign in to the backend first (the button at the top), then scan the QR code with your phone or tablet. Or open this page on the phone or tablet.',
    tokenOk: 'To carry your sign-in to a phone or tablet with a QR code, sign in to the backend first (the button at the top).',
    noBackend: 'Open this page on a phone or tablet to scan.',
    hintSession: 'Point the phone\'s camera at this. The code gives a sign-in for 2 minutes; do not share a picture of it.',
    hintToken: 'Point the phone\'s camera at this. It contains your backend access token: do not share a picture of it.',
    couldNotMake: 'Could not make a QR code. Check your connection and try again.',
    phoneTitle: 'Sign this phone in?',
    phoneText: 'You scanned a QR code from another screen. Signing in here puts this phone in the same account, so your sites and saved scans are here too and scans from this phone are saved to it. Only do this if you showed the QR code yourself.',
    phoneYes: 'Sign in and start scanning',
    phoneNo: 'Cancel',
    phoneFailed: 'This QR code has run out or was already used. Show a new one on the other screen.',
  };

  // ---- what this device can do ----
  // The motion sensors: iOS asks permission first (so it has them), elsewhere a sensor sends a reading with real numbers; a computer sends none, or one with nothing in it.
  const isReading = e => !!e && e.alpha !== null && e.alpha !== undefined && e.beta !== null && e.beta !== undefined;
  const motionAvailable = ({ asksPermission, gotReading }) => !!asksPermission || !!gotReading;
  // The camera: the browser has the API, and (when it can say) lists a video input. kinds is null when the list could not be had.
  const cameraAvailable = ({ hasApi, kinds }) => !!hasApi && (kinds === null || kinds === undefined || kinds.includes('videoinput'));
  // { ok, text }: may the Start button be used. A page that is not secure is left alone (the page says why the camera is blocked there).
  function sensorVerdict({ camera, motion, secure }) {
    if (secure === false || (camera && motion)) return { ok: true, text: TEXT.ok };
    const why = !camera && !motion ? TEXT.noBoth : (motion ? TEXT.noCamera : TEXT.noMotion);
    return { ok: false, text: why + TEXT.needPhone };
  }

  // ---- the card ----
  // What the card shows. sensors: null while checking, else { ok }. kind: 'wait' (do not show yet), 'offer' (a signed-in person: show the QR button),
  // 'signin' (not signed in: ask them to sign in; link is where), 'none' (no backend: nothing to sign in to).
  const signinCard = (hosted, blocked) => ({ kind: 'signin', link: hosted ? { href: 'auth/login', text: TEXT.signInLink } : null,
    text: TEXT[(hosted ? 'signin' : 'token') + (blocked ? 'Blocked' : 'Ok')] });
  function cardView({ mode, status, sensors }) {
    if (!sensors || status === 'unknown') return { kind: 'wait', text: '', link: null };
    const blocked = !sensors.ok;
    if (status === 'none') return { kind: 'none', text: blocked ? TEXT.noBackend : '', link: null };
    if (status === 'guest' || status === 'signin') return signinCard(mode === 'session', blocked);
    return { kind: 'offer', link: null, text: blocked ? TEXT.offerBlocked : TEXT.offerOk };
  }

  // ---- the QR code ----
  // The address the phone opens. On the hosted app it carries only the short code (in the part after #, which is never sent to a server and not logged);
  // on the local server it carries the access token, as the first-time sign-in link does.
  function handoffUrl({ href, mode, code, token }) {
    const base = String(href).split(/[?#]/)[0];
    return mode === 'session' ? base + '#handoff=' + encodeURIComponent(code) : base + '#token=' + encodeURIComponent(token);
  }
  // The short code in a link's #handoff=..., or null.
  function codeFromHash(hash) {
    const m = /(?:^|[#&])handoff=([A-Za-z0-9_-]{22})(?:&|$)/.exec(String(hash));
    return m ? m[1] : null;
  }
  // On the phone: a code in the link and not signed in yet -> ask first ('confirm'); already signed in -> just tidy the link ('tidy'); no code -> 'none'.
  const phonePlan = ({ hash, signedIn }) => (!codeFromHash(hash) ? 'none' : (signedIn ? 'tidy' : 'confirm'));
  const secondsLeft = (expiresAt, now) => Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const countdownText = s => 'Valid for ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' more. After that, show a new one.';
  const qrHint = mode => (mode === 'session' ? TEXT.hintSession : TEXT.hintToken);
  // The squares of the QR code for text: a grid of true (dark) and false (light). lib is the vendored qrcode-generator.
  function matrix(lib, text) {
    // Stryker disable next-line StringLiteral: the library treats any unknown mode as Byte, so naming it changes nothing; it is named to say what is meant
    const q = lib(0, 'M'); q.addData(text, 'Byte'); q.make();
    const n = q.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (__, c) => q.isDark(r, c)));
  }
  // The server's reply to making a code: { ok, code, expiresIn }, or { ok: false, text }.
  const madeCode = r => (r && r.ok && r.json && r.json.code ? { ok: true, code: r.json.code, expiresIn: r.json.expiresIn } : { ok: false, text: TEXT.couldNotMake });

  const api = { TEXT, isReading, motionAvailable, cameraAvailable, sensorVerdict, cardView, handoffUrl, codeFromHash, phonePlan, secondsLeft, countdownText, qrHint, matrix, madeCode };
  // Stryker disable next-line all: module wrapper (Node exports, browser global); both ends are exercised by the tests and the E2E suite
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.QrLogin = api;
})(globalThis);
