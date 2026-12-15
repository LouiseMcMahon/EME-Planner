// The first-run tour: js/tour.js (steps, when to offer it, what to remember). Run: node test/tour-test.js
const T = require('../js/tour.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const cur = { version: T.VERSION, outcome: 'done' };

// ---- when to offer it ----
check('new user, nothing saved: offered', T.shouldAutoStart({ saved: null, hasSavedPlanner: false }) === true);
check('returning user with a saved planner: not offered', T.shouldAutoStart({ saved: null, hasSavedPlanner: true }) === false);
check('finished this version: not offered', T.shouldAutoStart({ saved: cur, hasSavedPlanner: false }) === false);
check('skipped this version: not offered', T.shouldAutoStart({ saved: { version: T.VERSION, outcome: 'skipped' }, hasSavedPlanner: false }) === false);
check('saw an older version: offered again', T.shouldAutoStart({ saved: { version: T.VERSION - 1, outcome: 'done' }, hasSavedPlanner: false }) === true);
check('a newer version number than ours still counts as seen', T.shouldAutoStart({ saved: { version: T.VERSION + 1, outcome: 'done' }, hasSavedPlanner: false }) === false);
check('an outcome with no version is treated as unseen', T.shouldAutoStart({ saved: { outcome: 'done' }, hasSavedPlanner: false }) === true);
check('a version with no outcome is treated as unseen', T.shouldAutoStart({ saved: { version: T.VERSION }, hasSavedPlanner: false }) === true);
check('an unknown outcome is treated as unseen', T.shouldAutoStart({ saved: { version: T.VERSION, outcome: 'maybe' }, hasSavedPlanner: false }) === true);
check('garbage saved values are treated as unseen', [undefined, 'x', 5, [], { version: 'a' }].every(v => T.shouldAutoStart({ saved: v, hasSavedPlanner: false })));
check('stateOf: clean values pass through', JSON.stringify(T.stateOf({ version: 1, outcome: 'skipped' })) === '{"version":1,"outcome":"skipped"}');
check('stateOf: nothing gives version 0, no outcome', JSON.stringify(T.stateOf(null)) === '{"version":0,"outcome":null}');
check('stateOf: version below 1 is 0', T.stateOf({ version: 0.5, outcome: 'done' }).version === 0 && T.stateOf({ version: -3, outcome: 'done' }).version === 0);
check('stateOf: version 1 is kept', T.stateOf({ version: 1, outcome: 'done' }).version === 1);

// ---- what to remember ----
check('nextState: done', JSON.stringify(T.nextState('done')) === JSON.stringify({ version: T.VERSION, outcome: 'done' }));
check('nextState: skipped', JSON.stringify(T.nextState('skipped')) === JSON.stringify({ version: T.VERSION, outcome: 'skipped' }));
check('nextState: anything else counts as skipped', T.nextState(undefined).outcome === 'skipped' && T.nextState('closed').outcome === 'skipped');
check('outcomeOnClose: last step is done, anywhere else is skipped', T.outcomeOnClose(true) === 'done' && T.outcomeOnClose(false) === 'skipped');
check('what is remembered feeds back into shouldAutoStart', T.shouldAutoStart({ saved: T.nextState('skipped'), hasSavedPlanner: false }) === false);

// ---- steps ----
check('visibleSteps drops steps whose target is missing, keeps order', JSON.stringify(T.visibleSteps([{ target: '#a' }, { target: '#b' }, { target: '#c' }], s => s !== '#b')) === '[{"target":"#a"},{"target":"#c"}]');
check('visibleSteps with everything present keeps all', T.visibleSteps(T.STEPS, () => true).length === T.STEPS.length);
check('every step has a target id, a title, text and a side', T.STEPS.every(s => /^#\w+$/.test(s.target) && s.title && s.text.length > 20 && ['top', 'bottom', 'left', 'right'].includes(s.side)));
check('the tour has a step for each part of the page', T.STEPS.length === 12 && T.STEPS[0].target === '#sitesCard' && T.STEPS[T.STEPS.length - 1].target === '#dataLink');
check('step targets are unique', new Set(T.STEPS.map(s => s.target)).size === T.STEPS.length);
const all = JSON.stringify([T.WELCOME, T.STEPS, T.LABELS]);
check('wording says "obstruction", never "tree"', !/\btrees?\b|treeline|treetop/i.test(all) && /obstruction/.test(all));
check('welcome and button labels are present', T.WELCOME.title && T.WELCOME.text && T.LABELS.start && T.LABELS.skip && T.LABELS.next && T.LABELS.prev && T.LABELS.done && /\{\{current\}\}/.test(T.LABELS.progress) && /\{\{total\}\}/.test(T.LABELS.progress));
process.exit(fail ? 1 : 0);
