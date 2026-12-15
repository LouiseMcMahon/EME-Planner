/* The wording and tables of the shared sked page and of the owner's share page, with no page in it (js/sked-page.js and js/share-page.js read and draw).
 * The computation is in js/skedshare.js. Everything here that comes from the other person (their name) is escaped before it goes into HTML. */
(function (root) {
  'use strict';
  const dep = (name, file) => root[name] || require(file);
  // Stryker disable next-line StringLiteral: the global name is only looked up in the browser; in Node the require path decides
  const SS = dep('SkedShare', './skedshare.js'), Lc = dep('Locator', './locator.js'), AS = dep('AppState', './appstate.js'), BT = dep('BandTable', './bandtable.js'), PV = dep('PlanView', './planview.js'), LC = dep('LinkCalc', './linkcalc.js');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameOf = view => view.label || 'a station';

  const durText = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + PV.pad(m % 60) + ' min' : ''); };
  // 'Sat 19 Dec 14:20–17:05 UTC (2 h 45 min)', with the end's day when the window crosses midnight.
  function spanText(w, tz) {
    const T = AS.time, endDay = T.date(w.t1 - 1, tz) === T.date(w.t0, tz) ? '' : T.date(w.t1 - 1, tz) + ' ';
    return T.date(w.t0, tz) + ' ' + T.hhmm(w.t0, tz) + '–' + endDay + T.hhmm(w.t1, tz) + ' ' + T.label(tz) + ' (' + durText(w.t1 - w.t0) + ')';
  }
  const bandName = f => { const b = BT.BANDS.find(x => x[0] === f); return (b ? b[1] + ' ' : '') + '(' + f + ' MHz)'; };
  const qualityText = x => (x < 0.05 ? 'the best of the period' : x.toFixed(1) + ' dB worse than the best');
  const sign = x => (x >= 0 ? '+' : '') + x.toFixed(1);
  // Whether the two can work each other at the window's best moment, from the margins (dB above the mode's threshold; 0 is just enough).
  function verdictText(m, mode, name) {
    if (m.a === null) return 'Enter your antenna gain and power, and ask them to share theirs, to see whether the link works.';
    const parts = 'you hear them ' + sign(m.a) + ' dB, they hear you ' + sign(m.b) + ' dB';
    const head = { both: 'Should work both ways', hearThem: 'You should hear ' + name + ' but they may not hear you', theyHearYou: name + ' should hear you but you may not hear them',
      neither: 'Neither end is likely to copy the other' }[LC.qso(m.a, m.b)];
    return head + ' in ' + SS.modeById(mode).name + ' (' + parts + ').';
  }
  const noWindows = days => 'No time in the next ' + days + ' days when the Moon is usable at both stations for at least ' + SS.MIN_WINDOW_MIN + ' minutes. Try more days, a lower minimum elevation or another band.';
  // The message a visitor can paste into an email or chat. o = { name, freq, days, start, tz }.
  function summaryText(res, o) {
    const head = 'Moon windows for a sked with ' + o.name + ' on ' + bandName(o.freq) + ', ' + o.days + ' days from ' + AS.time.date(o.start, o.tz) + ':';
    if (!res.windows.length) return head + '\n' + noWindows(o.days);
    return head + '\n' + res.windows.map((w, n) => (n + 1) + '. ' + spanText(w, o.tz) + ' · best around ' + AS.time.hhmm(w.peakT, o.tz) + ' · ' + qualityText(w.excess) +
      ' · Moon ' + Math.round(w.aEl) + '° for me, ' + Math.round(w.bEl) + '° for you').join('\n');
  }

  // The results table (HTML). o = { name, mode, days, tz }.
  function resultsHtml(res, o) {
    if (!res.windows.length) return '<p class="hint">' + esc(noWindows(o.days)) + '</p>';
    const T = AS.time, head = ['#', 'When', 'Best around', 'Moon: you / them', 'Sky noise', 'Compared with the best'];
    const rows = res.windows.map((w, n) => '<tr class="skwin"><td>' + (n + 1) + '</td><td>' + esc(spanText(w, o.tz)) + '</td><td>' + T.hhmm(w.peakT, o.tz) + '</td><td>' + Math.round(w.aEl) + '° / ' + Math.round(w.bEl) + '°</td>' +
      '<td>' + PV.GRADE_TXT[w.grade] + '</td><td>' + esc(qualityText(w.excess)) + '</td></tr><tr class="skverdict"><td></td><td colspan="5" class="hint">' + esc(verdictText(w.margin, o.mode, o.name)) + '</td></tr>').join('');
    return '<div class="tablewrap"><table><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr>' + rows + '</table></div>' +
      '<p class="hint">' + res.count + ' window' + (res.count === 1 ? '' : 's') + ' in all; the best ' + res.windows.length + ' are listed. “Best around” is the time in each window with the least loss.</p>';
  }

  // ---- the page you open from a link ----
  // Who it is and what they chose to show: the label, the locator, the date, the bands.
  const whoText = view => nameOf(view) + ' · locator ' + view.loc + ' · ' + view.bands.map(bandName).join(', ');
  const whoHint = view => 'Only the 6-character locator square is shared, not an exact position. Their obstruction profile and antenna figures are used for the calculation. Updated ' + String(view.updatedAt || '').slice(0, 10) + '.';
  const savedText = (S, freq) => 'Using your saved station: locator ' + Lc.latLonToLoc(S.lat, S.lon) + (S.ants[freq] ? ', with your ' + bandName(freq) + ' antenna and radio figures.' : '. You have no antenna figures saved for ' + bandName(freq) + ', so typical receiver noise is assumed.');
  const NO_LINK = 'This page opens from a link that someone sends you after they share their station. Ask them for theirs.';
  const FORM_HINT = 'Your answers stay in this browser. Nothing you type here is sent anywhere; the windows are worked out on this page. Sign in to use your saved station instead.';

  // ---- the owner's page (share.html) ----
  const OWNER = {
    needSignIn: 'Sign in to share a sked page. The link shows your saved station, so it has to be saved to your account.',
    noStation: 'Save your station in the planner first: the link shows your location square, obstruction profile and antenna figures.',
    shows: 'Anyone with the link sees: the name below, your 6-character locator square (not your exact position), your obstruction profile, and the antenna and radio figures for the bands you tick. They do not see your sites, scans, photos, DX list or QRZ login. It follows your saved settings, so changes you make in the planner reach the link once they have synced.',
    saved: 'Saved. Send this link to the person you want to sked with.',
    stopped: 'Sharing stopped. The old link no longer works.',
    copied: 'Link copied.', copyFailed: 'Could not copy: select the link and copy it yourself.',
    needBand: 'Tick at least one band.', stopAsk: 'Stop sharing? The link will stop working for everyone who has it.',
  };
  // The bands to offer, each with whether it is ticked: the bands of an existing share, or else every band with antenna figures saved (and the planner's own band).
  function bandChoices(raw, share) {
    const ants = (raw && raw.ants) || {}, seen = new Set();
    return BT.BANDS.filter(([f]) => !seen.has(f) && seen.add(f)).map(([f, name]) => {
      const has = !!ants[f] && Object.keys(ants[f]).length > 0;
      return { f, label: name + ' (' + f + ' MHz)', hasAnt: has, checked: share ? share.bands.includes(f) : has || !!(raw && raw.freq === f) };
    });
  }
  // The links to give out: the planner (index.html) or the quick sked.html, next to this page, with the code.
  const linkTo = (page, href, code) => href.split(/[?#]/)[0].replace(/[^/]*$/, '') + page + '?c=' + encodeURIComponent(code);
  const linkUrl = (href, code) => linkTo('index.html', href, code), quickUrl = (href, code) => linkTo('sked.html', href, code);
  const joinFailed = 'That shared link did not work. It may have been stopped or mistyped: ask them for a new one.';
  // The note on the planner when someone opens a link: who shared, and what to do next.
  const joinedText = view => nameOf(view) + ' shared their station. The planner now shows their side of the Moon through their own obstructions, '
    + 'and yours through yours. Set your location and obstructions on the left, and the times when both of you can work appear in the DX station card '
    + 'and the timeline. Everything stays in this browser until you sign in.';

  const api = { esc, nameOf, durText, spanText, bandName, qualityText, verdictText, noWindows, summaryText, resultsHtml, whoText, whoHint, savedText, FORM_HINT, NO_LINK, OWNER,
    bandChoices, linkUrl, quickUrl, joinedText, joinFailed };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SkedView = api;
})(globalThis);   // globalThis is window in a browser
