// End-to-end tests of the front end (npm run test:e2e). They run against a THROWAWAY server (own port, own empty data folder) and
// always in sandbox mode, so your real data (data/state.json, data/scans/) and your running servers (8787, 8788) are never touched.
// Browser: Playwright's Chromium by default (npx playwright install chromium); set E2E_CHANNEL=msedge or chrome to use an installed one.
const { defineConfig } = require('@playwright/test'), os = require('os'), fs = require('fs'), path = require('path');
const PORT = +process.env.E2E_PORT || 8815, dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-e2e-'));
module.exports = defineConfig({
  testDir: './test/e2e', timeout: 30000, fullyParallel: false, workers: 1, retries: 0, reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:' + PORT, channel: process.env.E2E_CHANNEL || undefined, headless: true, timezoneId: 'UTC', locale: 'en-GB' },
  webServer: { command: 'node server/server.js', url: 'http://127.0.0.1:' + PORT + '/index.html', reuseExistingServer: false, timeout: 20000,
    env: { EME_DATA: dataDir, EME_TOKEN: 'e2e-token', PORT: String(PORT), HOST: '127.0.0.1' } },
});
