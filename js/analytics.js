/* Anonymous usage counting: which events may be counted, and when the page may send one. No page access here (the page script env.js sends the request).
 * What is counted is a fixed list of event names. Nothing else is ever sent: no values, no text, no position, no account. */
(function (root) {
  'use strict';
  // The only events the server accepts. Adding one is a change to data.html section 9 too.
  const EVENTS = ['page_view', 'scan_saved', 'site_saved', 'faraday_on', 'qrz_lookup'];
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost|.*\.test)$/;

  // The event name from a request body, or null when it is not on the list.
  const eventName = body => (body && EVENTS.includes(body.name) ? body.name : null);

  // Whether this page may send a count. Never in the sandbox, on a developer's own machine, when the browser says Do Not Track, or in an automated browser.
  // ctx: { sandbox, hostname, dnt ('1' means do not track), webdriver }
  function shouldTrack(ctx) {
    if (ctx.sandbox || ctx.webdriver || ctx.dnt === '1' || ctx.dnt === 'yes') return false;
    return !LOCAL.test(String(ctx.hostname));
  }

  // The visitor address CloudFront passes on ("203.0.113.9:4711" or "[2001:db8::1]:4711") without its port; '' when there is none.
  function viewerAddress(header) {
    const s = String(header || '').trim();
    const v6 = /^\[(.+)\]:\d+$/.exec(s);
    if (v6) return v6[1];
    const v4 = /^([^:]+):\d+$/.exec(s);
    return v4 ? v4[1] : s;
  }

  const api = { EVENTS, eventName, shouldTrack, viewerAddress };
  // Stryker disable next-line all: module wrapper (Node exports, browser global)
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Analytics = api;
})(globalThis);   // globalThis is window in a browser
