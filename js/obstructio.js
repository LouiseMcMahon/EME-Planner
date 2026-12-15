/* Wording and rules behind the obstruction page's saved-profile dialog. No page access (see js/obstructions.js). */
(function (root) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Saved profiles dialog: the message above the table, or '' when the list can be shown.
  function profileHint(available, ready) {
    if (!available) return 'No backend is connected. Run the server (node server/server.js) and open the app from it to save profiles.';
    return ready ? '' : 'Not signed in to the backend. Use the ☁ button at the top.';
  }
  const PROFILE_SOURCES = { scan: '📱 live scan', photo: '📷 photo', manual: '✏️ manual' };
  // The table of saved profiles; fmtDate(isoString) formats the saved time.
  function profileTable(list, fmtDate) {
    if (!list.length) return '<tbody><tr><td class="empty" style="cursor:default">Nothing saved yet.</td></tr></tbody>';
    return '<thead><tr><th>Saved</th><th>Name</th><th>Source</th><th>Tallest</th><th></th></tr></thead><tbody>' +
      list.map(s => '<tr style="cursor:default"><td>' + fmtDate(s.createdAt) + '</td><td>' + esc(s.label) + '</td><td>' + (PROFILE_SOURCES[s.source] || esc(s.source)) + '</td><td>' + s.maxEl.toFixed(0) + '°</td>' +
        '<td><button data-load="' + s.id + '">Load</button> <button data-del="' + s.id + '">Delete</button></td></tr>').join('') + '</tbody>';
  }

  const api = { profileHint, profileTable };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ObstructIO = api;
})(globalThis);   // globalThis is window in a browser
