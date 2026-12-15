// Turns Chromium's V8 coverage (what Playwright's page.coverage returns) into "which characters ran" and then "which lines ran".
// Pure functions: no files, no browser. tools/e2e-coverage.js and test/e2e/coverage-fixture.js use them; test/e2e-tools-test.js tests them.

// V8 reports nested ranges, outer first: a count of 0 inside a function that ran means a branch that did not. Paint outer ranges first so
// the inner ones override them. Returns the covered stretches as [start, end) pairs.
function coveredIntervals(entry) {
  const len = entry.source.length, hit = new Uint8Array(len), ranges = [];
  for (const f of entry.functions) for (const r of f.ranges) ranges.push(r);
  ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  for (const r of ranges) hit.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(r.endOffset, len));
  return stretches(hit);
}

// A row of 0/1 flags as the [start, end) stretches of ones.
function stretches(hit) {
  const out = []; let from = -1;
  for (let i = 0; i <= hit.length; i++) {
    const on = hit[i] === 1;
    if (on && from < 0) from = i;
    else if (!on && from >= 0) { out.push([from, i]); from = -1; }
  }
  return out;
}

// Marks stretches (from any number of tests) on one array of characters, so a character counts as covered if any test ran it.
function unionInto(hit, intervals) { for (const [s, e] of intervals) hit.fill(1, s, Math.min(e, hit.length)); return hit; }

// A line that holds code: not blank, not a comment-only line.
const isCode = t => !!t && !/^(\/\/|\*|\/\*)/.test(t);

// Numbers each code line (1-based, in the file) and summarises. uncovered is a list of "from-to" line ranges for the gap report.
function summarise(source, hit) {
  const all = source.split('\n'); let offset = 0; const code = [];
  all.forEach((text, i) => {
    const t = text.trim(), first = offset + text.length - text.trimStart().length;
    if (isCode(t)) code.push({ no: i + 1, covered: hit[first] === 1 });
    offset += text.length + 1;
  });
  const covered = code.filter(l => l.covered).length;
  return { lines: code.length, covered, pct: code.length ? Math.floor((1000 * covered) / code.length) / 10 : 100, uncovered: ranges(code.filter(l => !l.covered).map(l => l.no)) };
}

// [3,4,5,9] -> ['3-5', '9']
function ranges(nums) {
  const out = []; let a = null, b = null;
  for (const n of nums) { if (a !== null && n === b + 1) b = n; else { if (a !== null) out.push(a === b ? String(a) : a + '-' + b); a = b = n; } }
  if (a !== null) out.push(a === b ? String(a) : a + '-' + b);
  return out;
}

module.exports = { coveredIntervals, unionInto, summarise, ranges };
