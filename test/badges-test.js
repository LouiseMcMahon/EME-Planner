// Tests for tools/badges.js (README badge JSON).
const assert = require('assert'), { colour, badge, coveragePct, mutationPct } = require('../tools/badges.js');
assert.strictEqual(colour(100), 'brightgreen'); assert.strictEqual(colour(95), 'green'); assert.strictEqual(colour(85), 'yellowgreen');
assert.strictEqual(colour(75), 'yellow'); assert.strictEqual(colour(60), 'orange'); assert.strictEqual(colour(10), 'red');
assert.deepStrictEqual(badge('coverage', 87.25), { schemaVersion: 1, label: 'coverage', message: '87.3%', color: 'yellowgreen' });
assert.strictEqual(badge('x', 100).message, '100%');
assert.strictEqual(coveragePct({ total: { lines: { pct: 91.5 } } }), 91.5);
const m = s => ({ status: s });
assert.strictEqual(mutationPct([{ files: { a: { mutants: [m('Killed'), m('Timeout'), m('Survived'), m('NoCoverage'), m('Ignored'), m('CompileError')] } } }, { files: { b: { mutants: [m('Killed'), m('Killed')] } } }]), 100 * 4 / 6);
assert.strictEqual(mutationPct([{}]), 0);
console.log('badges ok');
