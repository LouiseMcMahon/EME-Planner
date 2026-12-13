// Stryker test runner for this project's plain-script tests (node test/x.js). It replaces the "command" runner so that
//   1. the tests run in the Stryker worker process: no new Node process per mutant;
//   2. Stryker knows which test covers which mutant (coverageAnalysis "perTest"), so a mutant only runs the tests that
//      reach its code, and mutants no test reaches are reported as "no coverage" without running anything;
//   3. a mutant that loops forever is stopped by Stryker's hit limit instead of waiting for the 20 s timeout.
// A "test" is one snapshot (snap(name, value) in test/snap.js, found by reading the test file) or, for a test file that does
// not use snapshots, the whole file. Test files are not changed: this runner rewrites snap(name, value) to snap(name, () => value)
// in memory so that a snapshot that does not cover the mutant is never worked out.
// The files to run come from the environment variable SNAP_RUNNER_TESTS (a JSON list of paths, set by tools/mutate.js).
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { PluginKind, declareClassPlugin } from '@stryker-mutator/api/plugin';
import { DryRunStatus, MutantRunStatus, TestStatus } from '@stryker-mutator/api/test-runner';

const require = createRequire(import.meta.url);
const espree = require('espree');
const Module = require('node:module');

class ExitSignal { constructor(code) { this.code = code; } }
const HIT_LIMIT = /Hit count limit reached/;
const isFunction = n => n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression';
const isCallOf = (n, name) => n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === name && n.arguments.length >= 2;
const messageOf = e => String((e && e.message) || e);

// The edits that make a test file report its tests one at a time and lazily:
//   snap(name, value)      ->  snap(name, () => (value))                    (test/snap.js hands the snapshot to us)
//   check(name, ok, extra) ->  globalThis.__snapRunner.check(name, () => (ok))
// A call is only rewritten when its value is not already a function. Each edit is { start, end, text }.
function editsFor(node, out) {
  if (!node || typeof node.type !== 'string') return out;
  if (isCallOf(node, 'snap') && !isFunction(node.arguments[1])) { out.push({ start: node.arguments[1].range[0], end: node.arguments[1].range[0], text: '() => (' }, { start: node.arguments[1].range[1], end: node.arguments[1].range[1], text: ')' }); return out; }
  if (isCallOf(node, 'check')) {
    const [a, b] = [node.arguments[1], node.arguments[node.arguments.length - 1]];
    out.push({ start: node.callee.range[0], end: node.callee.range[1], text: 'globalThis.__snapRunner.check' }, { start: a.range[0], end: a.range[0], text: '() => (' }, { start: a.range[1], end: b.range[1], text: ')' });
    node.arguments.slice(0, 1).forEach(x => editsFor(x, out));
    return out;
  }
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (Array.isArray(v)) v.forEach(x => editsFor(x, out)); else if (v && typeof v === 'object') editsFor(v, out);
  }
  return out;
}
function rewrite(source) {
  const edits = editsFor(espree.parse(source, { ecmaVersion: 'latest', range: true, sourceType: 'script' }), []);
  let out = source;
  for (const e of edits.sort((x, y) => y.start - x.start || y.end - x.end)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { code: out, granular: edits.length > 0, usesSnap: /require\(['"]\.\/snap\.js['"]\)/.test(source) };
}

const cache = new Map();
function prepare(file) {
  if (!cache.has(file)) cache.set(file, rewrite(fs.readFileSync(file, 'utf8')));
  return cache.get(file);
}

function clearModules(root) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(root) && !k.includes('node_modules')) delete require.cache[k];
}
const nsOf = () => (globalThis.__stryker__ = globalThis.__stryker__ || {});
const result = (id, status, ms, message) => (status === TestStatus.Success ? { id, name: id, status, timeSpentMs: ms } : { id, name: id, status, timeSpentMs: ms, failureMessage: message });

// What the rewritten test file calls for each test. `plan`: { want: Set of ids to run or null for all, bail, seen: collects ids,
// asOne: run all tests as the one test named after the file }.
function hook(rel, file, plan, results) {
  const ns = nsOf(), count = new Map();
  const idOf = name => { const n = (count.get(name) || 0) + 1; count.set(name, n); return rel + '::' + name + (n > 1 ? '#' + n : ''); };
  const run = (id, fn) => {
    if (plan.seen) plan.seen.push(id);
    if ((plan.want && !plan.want.has(id)) || (plan.bail && results.some(r => r.status === TestStatus.Failed))) return;
    const t0 = Date.now();
    if (!plan.asOne) ns.currentTestId = id;
    try { fn(); results.push(result(id, TestStatus.Success, Date.now() - t0)); } catch (e) { results.push(result(id, TestStatus.Failed, Date.now() - t0, messageOf(e))); } finally { if (!plan.asOne) ns.currentTestId = undefined; }
  };
  return {
    file,
    test: (name, fn) => run(idOf(name), fn),
    check: (name, ok) => run(idOf(String(name)), () => { if (!ok()) throw new Error('check failed: ' + name); }),
  };
}

// Loads (runs) the test file as a script.
function load(file, code, results, loadId) {
  const t0 = Date.now();
  try {
    const m = new Module(file, null); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
    m._compile(code, file);
  } catch (e) {
    if (!(e instanceof ExitSignal) || e.code) results.push(result(loadId, TestStatus.Failed, Date.now() - t0, e instanceof ExitSignal ? 'test exited with code ' + e.code : messageOf(e)));
  }
}

// Runs one test file on freshly loaded modules (see hook() for `plan`). Returns the results of the tests that ran.
function runFile(rel, root, plan) {
  const file = path.join(root, rel), { code, granular } = prepare(file), results = [], ns = nsOf();
  const saved = { exit: process.exit, log: console.log, error: console.error };
  process.exit = c => { throw new ExitSignal(c); };
  console.log = () => {}; console.error = () => {};
  try {
    clearModules(root);
    if (granular) globalThis.__snapRunner = hook(rel, file, plan, results);
    const t0 = Date.now(), before = results.length;
    if (!granular || plan.asOne) ns.currentTestId = rel;
    load(file, code, results, granular ? rel + '::load' : rel);
    if (!granular && results.length === before) results.push(result(rel, TestStatus.Success, Date.now() - t0));
  } finally {
    ns.currentTestId = undefined; delete globalThis.__snapRunner;
    process.exit = saved.exit; console.log = saved.log; console.error = saved.error;
  }
  return results;
}

const files = () => JSON.parse(process.env.SNAP_RUNNER_TESTS || '[]');
const resetMutant = ns => { ns.activeMutant = undefined; ns.hitCount = undefined; ns.hitLimit = undefined; };
const failedOf = results => results.find(r => r.status === TestStatus.Failed);

// The tests of one file for the dry run. Each test is run on its own, on freshly loaded modules, so that what it reaches counts for
// it even when an earlier test already filled a cache (otherwise code that builds a cache would only be credited to the first test).
// A file whose tests do not pass on their own (one needs what another leaves behind) is run, and credited, as one test; so is a
// file of plain check() calls, which does its set-up at the top and would repeat it for every check.
const asOneTest = (rel, results) => {
  const bad = failedOf(results);
  return [bad ? result(rel, TestStatus.Failed, 0, bad.failureMessage) : result(rel, TestStatus.Success, results.reduce((s, r) => s + r.timeSpentMs, 0))];
};
function dryFile(rel, root, ns) {
  if (!prepare(path.join(root, rel)).usesSnap) return asOneTest(rel, runFile(rel, root, { want: null, asOne: true }));
  const before = ns.mutantCoverage ? JSON.parse(JSON.stringify(ns.mutantCoverage)) : undefined, seen = [], out = [result(rel + '::load', TestStatus.Success, 0)];
  runFile(rel, root, { want: new Set(), seen });
  for (const id of seen) out.push(...runFile(rel, root, { want: new Set([id]) }));
  if (!failedOf(out)) return out;
  ns.mutantCoverage = before;
  return asOneTest(rel, runFile(rel, root, { want: null, asOne: true }));
}

// The tests of one file that a mutant has to run, from the ids Stryker names (null: all of them).
function planFor(rel, want, bail) {
  if (!want) return { want: null, bail };
  const mine = [...want].filter(id => id === rel || id.startsWith(rel + '::'));
  if (!mine.length) return null;
  return { want: mine.includes(rel) ? null : new Set(mine), bail, whole: mine.includes(rel) };
}

class SnapRunner {
  capabilities() { return { reloadEnvironment: true }; }
  async dryRun() {
    const root = process.cwd(), tests = [], ns = nsOf();
    resetMutant(ns);
    for (const rel of files()) tests.push(...dryFile(rel, root, ns));
    return { status: DryRunStatus.Complete, tests, mutantCoverage: ns.mutantCoverage };
  }
  async mutantRun(options) {
    const root = process.cwd(), ns = nsOf(), want = options.testFilter ? new Set(options.testFilter) : null;
    ns.activeMutant = options.activeMutant.id;
    ns.hitCount = options.hitLimit === undefined ? undefined : 0; ns.hitLimit = options.hitLimit;
    let ran = 0;
    try {
      for (const rel of files()) {
        const plan = planFor(rel, want, !options.disableBail);
        if (!plan) continue;
        const results = runFile(rel, root, plan), bad = failedOf(results);
        ran += results.length;
        if (bad && HIT_LIMIT.test(bad.failureMessage)) return { status: MutantRunStatus.Timeout, reason: bad.failureMessage };
        if (bad && !options.disableBail) return { status: MutantRunStatus.Killed, killedBy: [plan.whole ? rel : bad.id], failureMessage: bad.failureMessage, nrOfTests: ran };
      }
      return { status: MutantRunStatus.Survived, nrOfTests: ran };
    } finally { resetMutant(ns); }
  }
}

export const strykerPlugins = [declareClassPlugin(PluginKind.TestRunner, 'snap', SnapRunner)];
