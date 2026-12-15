// End-to-end tests of the front end (npm run test:e2e). They run against a THROWAWAY server (own port, own empty data folder) and
// always in sandbox mode, so your real data (data/state.json, data/scans/) and your running servers (8787, 8788) are never touched.
// Browser: Playwright's Chromium by default (npx playwright install chromium); set E2E_CHANNEL=msedge or chrome to use an installed one.
const { defineConfig } = require('@playwright/test'), os = require('os'), fs = require('fs'), path = require('path');
const FEATURES = /(planner|obstructions|scan|pages|backdrop|menu|share)\.spec\.js$/;
const PORT = +process.env.E2E_PORT || 8815, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-e2e-'));
// token.spec.js gets a server of its own: the server locks an address out after 10 refused requests, and the other specs make a few unsigned ones on purpose
const TOKEN_PORT = PORT + 1, tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-e2e-token-'));
const server = (port, dir) => ({ command: 'node server/server.js', url: 'http://127.0.0.1:' + port + '/index.html', reuseExistingServer: false, timeout: 20000,
  env: { EME_DATA: dir, EME_TOKEN: 'e2e-token', PORT: String(port), HOST: '127.0.0.1' } });
// E2E_LIVE_URL=https://pr-12.preview.emeplanner.com runs against a deployed copy instead of the local server (see test/e2e/live.spec.js): the same feature
// tests as a guest, plus the live checks; add E2E_LIVE_USER and E2E_LIVE_PASSWORD for the signed-in test.
const LIVE = process.env.E2E_LIVE_URL;
const projects = LIVE
  ? [{ name: 'live-guest', use: { mode: 'live-guest' }, testMatch: /(live|planner|obstructions|scan)\.spec\.js$/ },
     ...(process.env.E2E_LIVE_USER ? [{ name: 'live-signed-in', use: { mode: 'live-signed-in' }, testMatch: /live\.spec\.js$/ }] : [])]
  : [{ name: 'local', use: { mode: 'local' }, testIgnore: /(live|token)\.spec\.js$/ },
     { name: 'guest', use: { mode: 'guest' }, testMatch: FEATURES },
     { name: 'signed-in', use: { mode: 'signed-in' }, testMatch: FEATURES },
     { name: 'token', use: { mode: 'local', baseURL: 'http://127.0.0.1:' + TOKEN_PORT }, testMatch: /token\.spec\.js$/ }];
module.exports = defineConfig({
  testDir: './test/e2e', timeout: LIVE ? 60000 : 30000, fullyParallel: false, workers: 1, retries: 0, reporter: [['list'], ['json', { outputFile: 'test-results/report.json' }]],
  projects,
  use: { baseURL: LIVE ? LIVE.replace(/\/?$/, '/') : 'http://127.0.0.1:' + PORT, channel: process.env.E2E_CHANNEL || undefined, headless: true, timezoneId: 'UTC', locale: 'en-GB' },
  webServer: LIVE ? undefined : [server(PORT, dataDir), server(TOKEN_PORT, tokenDir)],
});
