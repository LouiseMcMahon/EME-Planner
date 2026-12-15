// The decisions behind the E2E flow check (tools/check-flows.js), with no files and no browser, so test/e2e-tools-test.js can test them.
// Two kinds of fact go in: what the code HAS (page controls, API routes, sync statuses), read from the source by the parse functions, and what
// the tests DO (flows they cite, statuses their pages reached). Anything the code has that no test reaches comes out as a problem.

const STATES = ['signedOut', 'signedIn'];

// Flow x state pairs the manifest requires but no passing test cited, e.g. "sync.signOut@signedIn".
function missingFlows(manifest, passed) {
  const out = [];
  for (const f of manifest.flows) for (const s of f.states) if (!passed.has(f.id + '@' + s)) out.push(f.id + '@' + s);
  return out;
}

// The sign-in state a Playwright project proves: local and guest are nobody signed in, signed-in is signed in. Others (token, live-*) prove no state
// unless the test names one itself.
const PROJECT_STATE = { local: 'signedOut', guest: 'signedOut', 'signed-in': 'signedIn' };
// What a test's flow annotation proves: 'id@state' as written, or a bare 'id' in the state of the project that ran it (null when that project proves none).
function provedFlow(description, project) {
  if (description.includes('@')) return description;
  return Object.hasOwn(PROJECT_STATE, project) ? description + '@' + PROJECT_STATE[project] : null;
}

// Citations ("id@state") of flows the manifest does not know, or in a state the manifest does not list for that flow.
function unknownCitations(manifest, cited) {
  const known = new Map(manifest.flows.map(f => [f.id, f.states]));
  return [...cited].filter(c => { const [id, state] = c.split('@'); return !known.has(id) || !(known.get(id) || []).includes(state); });
}

// Manifest mistakes: duplicate ids, empty state lists, states that do not exist.
function manifestProblems(manifest) {
  const seen = new Set(), out = [];
  for (const f of manifest.flows) {
    if (seen.has(f.id)) out.push('duplicate flow ' + f.id);
    seen.add(f.id);
    if (!f.states.length || f.states.some(s => !STATES.includes(s))) out.push('flow ' + f.id + ' needs states from ' + STATES.join(', '));
  }
  return out;
}

// Ids of the things a person can click or type into, in a page's HTML or in HTML written by a script.
function interactiveIds(text) {
  const out = new Set(), re = /<(button|input|select|textarea|form|summary)\b[^>]*?\bid\s*=\s*["']([A-Za-z][\w-]*)["']/g;
  let m; while ((m = re.exec(text))) out.add(m[2]);
  return out;
}

// Which of the ids does no test source mention? A mention is the id as a whole word right after a quote, a hash or a backtick.
function unmentionedIds(ids, testText) {
  return [...ids].filter(id => !new RegExp('[\'"`#]' + id + '\\b').test(testText)).sort();
}

// Ignored ids that are no longer needed (a test now mentions them, or the control is gone): the ignore list may only shrink.
function staleIgnores(ignored, unmentioned) { const u = new Set(unmentioned); return ignored.filter(id => !u.has(id)); }
// Ids that are unmentioned and not ignored: new controls nobody tested.
function newGaps(unmentioned, ignored) { const i = new Set(ignored); return unmentioned.filter(id => !i.has(id)); }

// Ids grouped under the file that holds them, so the ignore list reads page by page: { "index.html": [...], "js/sites.js": [...] }.
function groupByFile(ids, where) { const out = {}; for (const id of ids) (out[where[id]] = out[where[id]] || []).push(id); return out; }
const flattenGroups = groups => Object.values(groups).flat();

// The API routes, from the ROUTES table in server/routes.js: [method or null, path as a plain prefix like /api/photos/].
function parseRoutes(src) {
  const out = [], re = /\[\s*(null|'[A-Z]+')\s*,\s*\/\^((?:\\\/|[A-Za-z0-9_-])+)/g;
  let m; while ((m = re.exec(src))) out.push({ method: m[1] === 'null' ? null : m[1].slice(1, -1), path: m[2].replace(/\\\//g, '/') });
  return out;
}
// A problem with reading the table, or ''. Every route pattern in the file starts with /^\/api; if the parser found fewer than that (a route written in
// another shape), or none, the route check would silently look at nothing, so say so.
function routeParseProblem(src) {
  const found = parseRoutes(src).length, written = (src.match(/\/\^\\\/api/g) || []).length;
  return found && found === written ? '' : 'read ' + found + ' routes from server/routes.js but it has ' + written + ' /api patterns: write routes as [method, /^\\/api\\/.../, handler] or teach tools/lib/flowgate.js parseRoutes the new shape';
}
// Is this route named in the test source? The whole path must appear in quotes (so /api/qrz is not satisfied by /api/qrz/credentials), and for a route
// with a method that method must appear in quotes within 80 characters of it. A path ending in / (a route with an id after it) matches as a prefix.
function routeNamed(r, text) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), tail = r.path.endsWith('/') ? '' : '(?![\\w/-])';
  const re = new RegExp('[\'"`]' + esc(r.path) + tail, 'g');
  for (let m; (m = re.exec(text));) {
    const near = text.slice(Math.max(0, m.index - 80), m.index + r.path.length + 80);
    if (!r.method || new RegExp('[\'"`]' + r.method + '[\'"`]').test(near)) return true;
  }
  return false;
}
// Routes no test names.
function untestedRoutes(routes, testText) { return routes.filter(r => !routeNamed(r, testText)).map(r => (r.method || 'ANY') + ' ' + r.path); }

// The sync statuses the app can show, from the BUTTON_TEXT table in js/authflow.js (unknown is only the state before the first answer).
function statusKeys(authflowSrc) {
  const m = /const BUTTON_TEXT = \{([^}]*)\}/.exec(authflowSrc);
  if (!m) return [];
  const body = m[1].replace(/'(?:[^'\\]|\\.)*'/g, "''");   // text inside the quotes ("Not saved: sign in") is not a key
  return [...body.matchAll(/(?:^|[\s,{])([a-z]+)\s*:/g)].map(x => x[1]).filter(k => k !== 'unknown');
}
const unreachedStatuses = (keys, seen) => keys.filter(k => !seen.has(k));

// A ratchet on percentages: no file may fall below its baseline (by more than slack points, so one timing-dependent line cannot fail a PR
// that did not touch it), and a file with no baseline must not be below `floor`.
function coverageRegressions(baseline, now, floor, slack) {
  const out = [];
  for (const [file, pct] of Object.entries(now)) {
    const b = Object.hasOwn(baseline, file) ? baseline[file] : floor;
    if (pct < b - slack) out.push(file + ' ' + pct + '% (baseline ' + b + '%)');
  }
  return out.concat(Object.keys(baseline).filter(f => !Object.hasOwn(now, f)).map(f => f + ' is in the baseline but was not measured'));
}

module.exports = { STATES, provedFlow, missingFlows, unknownCitations, manifestProblems, groupByFile, flattenGroups, interactiveIds, unmentionedIds, staleIgnores, newGaps, parseRoutes, routeParseProblem, untestedRoutes, statusKeys, unreachedStatuses, coverageRegressions };
