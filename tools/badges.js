// Builds the shields.io "endpoint" JSON files for the README badges (coverage and mutation score).
//   node tools/badges.js <coverage-summary.json> <mutation-report-dir> <out-dir>
// Coverage comes from c8 (npm run test:coverage). Mutation score comes from the Stryker JSON reports, one per module.
// Score = detected / (detected + undetected), the same definition Stryker uses (ignored and compile-error mutants do not count).
const fs = require('fs'), path = require('path');

function colour(pct) { return pct >= 100 ? 'brightgreen' : pct >= 90 ? 'green' : pct >= 80 ? 'yellowgreen' : pct >= 70 ? 'yellow' : pct >= 50 ? 'orange' : 'red'; }
function badge(label, pct) { return { schemaVersion: 1, label, message: pct.toFixed(1).replace(/\.0$/, '') + '%', color: colour(pct) }; }

function coveragePct(summary) { return summary.total.lines.pct; }

function mutationPct(reports) {
  let detected = 0, undetected = 0;
  for (const r of reports) for (const f of Object.values(r.files || {})) for (const m of f.mutants) {
    if (m.status === 'Killed' || m.status === 'Timeout') detected++;
    else if (m.status === 'Survived' || m.status === 'NoCoverage') undetected++;
  }
  return detected + undetected ? 100 * detected / (detected + undetected) : 0;
}

function main(covFile, mutDir, outDir) {
  const reports = fs.readdirSync(mutDir).filter(f => f.endsWith('.json') && f !== 'passed.json').map(f => JSON.parse(fs.readFileSync(path.join(mutDir, f), 'utf8')));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'coverage.json'), JSON.stringify(badge('coverage', coveragePct(JSON.parse(fs.readFileSync(covFile, 'utf8'))))));
  fs.writeFileSync(path.join(outDir, 'mutation.json'), JSON.stringify(badge('mutation score', mutationPct(reports))));
}

if (require.main === module) main(...process.argv.slice(2));
module.exports = { colour, badge, coveragePct, mutationPct };
