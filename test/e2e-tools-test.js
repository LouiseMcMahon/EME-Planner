// Tests for the E2E gates' decisions (tools/lib/v8cov.js and tools/lib/flowgate.js): what counts as covered, and what the flow check reports.
// Run: node test/e2e-tools-test.js
const V = require('../tools/lib/v8cov.js'), G = require('../tools/lib/flowgate.js');
let fails = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? ' (' + extra + ')' : '')); if (!ok) fails++; };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));

// ---- coverage maths ----
const entry = (source, ...ranges) => ({ source, functions: [{ ranges }] });
eq('a function that never ran is not covered', V.coveredIntervals(entry('0123456789', { startOffset: 0, endOffset: 10, count: 0 })), []);
eq('a whole script that ran is covered', V.coveredIntervals(entry('0123456789', { startOffset: 0, endOffset: 10, count: 1 })), [[0, 10]]);
eq('a branch inside a function that did not run is a gap', V.coveredIntervals(entry('0123456789', { startOffset: 0, endOffset: 10, count: 1 }, { startOffset: 4, endOffset: 7, count: 0 })), [[0, 4], [7, 10]]);
eq('inner ranges win whatever order they arrive in', V.coveredIntervals(entry('0123456789', { startOffset: 4, endOffset: 7, count: 0 }, { startOffset: 0, endOffset: 10, count: 1 })), [[0, 4], [7, 10]]);
eq('a nested range that ran inside one that did not is covered', V.coveredIntervals(entry('0123456789', { startOffset: 0, endOffset: 10, count: 0 }, { startOffset: 2, endOffset: 5, count: 3 })), [[2, 5]]);
eq('a range past the end of the source is cut off', V.coveredIntervals(entry('012', { startOffset: 0, endOffset: 50, count: 1 })), [[0, 3]]);
eq('ranges are written 3-5, 9', V.ranges([3, 4, 5, 9]), ['3-5', '9']);
eq('no numbers, no ranges', V.ranges([]), []);
eq('one number is a single entry', V.ranges([7]), ['7']);
const src = '// comment\nconst a = 1;\n\n  run();\n/* note */\n * more\nif (x) {\n  y();\n}\n';
const hit = new Uint8Array(src.length); V.unionInto(hit, [[src.indexOf('const'), src.indexOf('const') + 12], [src.indexOf('if'), src.length]]);
const s = V.summarise(src, hit);
eq('only code lines are counted (not comments or blanks)', [s.lines, s.covered], [5, 4]);
eq('the line whose first character did not run is listed', s.uncovered, ['4']);
check('percentage is rounded down to one decimal', V.summarise('a\nb\nc\n', V.unionInto(new Uint8Array(6), [[0, 1]])).pct === 33.3);
eq('a file with no code is fully covered', V.summarise('// nothing\n', new Uint8Array(11)).pct, 100);
eq('union keeps what any run covered', Array.from(V.unionInto(V.unionInto(new Uint8Array(4), [[0, 1]]), [[2, 9]])), [1, 0, 1, 1]);

// ---- flows ----
const manifest = { flows: [{ id: 'a.one', states: ['signedOut', 'signedIn'] }, { id: 'b.two', states: ['signedOut'] }] };
eq('every flow and state without a passing test is reported', G.missingFlows(manifest, new Set(['a.one@signedOut'])), ['a.one@signedIn', 'b.two@signedOut']);
eq('nothing missing when all pairs passed', G.missingFlows(manifest, new Set(['a.one@signedOut', 'a.one@signedIn', 'b.two@signedOut'])), []);
eq('an unknown flow, or a state the manifest does not list, is reported', G.unknownCitations(manifest, new Set(['a.one@signedOut', 'zzz@signedOut', 'b.two@signedIn'])), ['zzz@signedOut', 'b.two@signedIn']);
eq('a well-formed manifest has no problems', G.manifestProblems(manifest), []);
eq('duplicate ids, empty and invalid states are reported', G.manifestProblems({ flows: [{ id: 'x', states: ['signedOut'] }, { id: 'x', states: [] }, { id: 'y', states: ['nobody'] }] }),
  ['duplicate flow x', 'flow x needs states from signedOut, signedIn', 'flow y needs states from signedOut, signedIn']);

eq('a bare flow id is proved in the state of the project that ran it', [G.provedFlow('a.b', 'local'), G.provedFlow('a.b', 'guest'), G.provedFlow('a.b', 'signed-in')], ['a.b@signedOut', 'a.b@signedOut', 'a.b@signedIn']);
eq('an id with a state is taken as written; a project that proves no state proves a bare id nowhere', [G.provedFlow('a.b@signedIn', 'local'), G.provedFlow('a.b', 'token'), G.provedFlow('a.b', 'live-guest')], ['a.b@signedIn', null, null]);

// ---- controls ----
const html = '<button id="save" class="x">Save</button><input type="text" id="lat"><div id="notAControl"></div><select\n id="band"></select><a id="link">x</a><form id="f"></form><summary id="s"></summary><textarea id="t"></textarea><button class="y" disabled>x</button>';
eq('buttons, inputs, selects, textareas, forms and summaries are controls; divs and links are not', [...G.interactiveIds(html)].sort(), ['band', 'f', 'lat', 's', 'save', 't']);
eq('an id after the quote, hash or backtick counts as mentioned', G.unmentionedIds(['save', 'lat', 'band'], "click('#save'); fill(page, 'lat', 1); `${band}`"), ['band']);
eq('an id inside a longer word is not a mention', G.unmentionedIds(['lat'], "page.locator('#latitude'); 'translate'"), ['lat']);
eq('new gaps are unmentioned ids that are not ignored', G.newGaps(['a', 'b'], ['b']), ['a']);
eq('ignored ids that are now mentioned or gone are stale', G.staleIgnores(['a', 'b', 'c'], ['b']), ['a', 'c']);

// ---- routes and statuses ----
const routes = "[['GET', /^\\/api\\/ionosphere$/, f], ['PUT', /^\\/api\\/qrz\\/credentials$/, g], [null, /^\\/api\\/photos\\/([a-z0-9]{1,40})$/, h]]";
eq('routes are read with their method and plain path', G.parseRoutes(routes), [{ method: 'GET', path: '/api/ionosphere' }, { method: 'PUT', path: '/api/qrz/credentials' }, { method: null, path: '/api/photos/' }]);
eq('a route no test names is reported with its method', G.untestedRoutes(G.parseRoutes(routes), "get('GET', '/api/ionosphere'); '/api/photos/abc'"), ['PUT /api/qrz/credentials']);
eq('a route is named only by its whole path, so /api/qrz is not satisfied by /api/qrz/credentials', G.untestedRoutes([{ method: 'GET', path: '/api/qrz' }], "put('PUT', '/api/qrz/credentials')"), ['GET /api/qrz']);
eq('a route with a method needs that method near the path', G.untestedRoutes([{ method: 'DELETE', path: '/api/account' }, { method: 'PUT', path: '/api/account' }], "count('DELETE', '/api/account')"), ['PUT /api/account']);
eq('a method far from the path does not count', G.untestedRoutes([{ method: 'PUT', path: '/api/x' }], "'PUT'" + ' '.repeat(200) + "'/api/x'"), ['PUT /api/x']);
eq('a route with any method needs only the path; an id route matches as a prefix', G.untestedRoutes([{ method: null, path: '/api/state' }, { method: null, path: '/api/photos/' }], "fetch('/api/state'); '/api/photos/abc'"), []);
eq('the table is read fully, or the problem is named', [G.routeParseProblem(routes), G.routeParseProblem('[["GET", /^\\/api\\/a$/, f], [null, /^\\/api\\/b$/, g]]').slice(0, 24), G.routeParseProblem('nothing').slice(0, 24)], ['', 'read 1 routes from serve', 'read 0 routes from serve']);
eq('ids are grouped under the file that holds them', G.groupByFile(['a', 'b', 'c'], { a: 'x.html', b: 'y.js', c: 'x.html' }), { 'x.html': ['a', 'c'], 'y.js': ['b'] });
eq('groups are flattened back to ids', G.flattenGroups({ 'x.html': ['a', 'c'], 'y.js': ['b'] }), ['a', 'c', 'b']);
const af = "const BUTTON_TEXT = { none: '', unknown: '', signin: '☁ Sign in', guest: '☁ Not saved: sign in', synced: '☁ Synced' };";
eq('statuses come from the keys, not from words inside the quoted text, and unknown is left out', G.statusKeys(af), ['none', 'signin', 'guest', 'synced']);
eq('no table, no statuses', G.statusKeys('const x = 1;'), []);
eq('statuses no test reached are reported', G.unreachedStatuses(['none', 'guest', 'synced'], new Set(['guest'])), ['none', 'synced']);

// ---- coverage ratchet ----
eq('a file below its baseline fails; within the slack passes', G.coverageRegressions({ a: 80, b: 90 }, { a: 79.6, b: 89 }, 0, 0.5), ['b 89% (baseline 90%)']);
eq('a new file is held to the floor', G.coverageRegressions({}, { n: 10 }, 20, 0), ['n 10% (baseline 20%)']);
eq('a file in the baseline that was not measured is reported', G.coverageRegressions({ gone: 50 }, {}, 0, 0), ['gone is in the baseline but was not measured']);
eq('equal or higher coverage passes', G.coverageRegressions({ a: 80 }, { a: 95 }, 0, 0), []);

console.log(fails ? fails + ' FAILED' : 'All passed'); process.exit(fails ? 1 : 0);
