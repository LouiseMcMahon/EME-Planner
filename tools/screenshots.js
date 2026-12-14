/* global document */
/* Re-takes the README screenshots (docs/images/*.png) with made-up demo data: a demo location and obstructions, never your own.
 * Run:  node tools/screenshots.js   (needs `npm install` once; set E2E_CHANNEL=msedge or chrome to use an installed browser)
 * It starts its own throwaway server on port 8826 with a throwaway data folder and opens pages in sandbox mode, so your data is not touched. */
const { chromium } = require('@playwright/test');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const PORT = 8826, OUT = path.join(__dirname, '..', 'docs', 'images');

// The obstruction profile is a real, complicated back garden (elevations, foliage types and depths only: no location or photo). The station location is made up.
function demoState() {
  const h = JSON.parse(fs.readFileSync(path.join(__dirname, 'demo-horizon.json'), 'utf8'));
  return { lat: 51.52, lon: -0.12, freq: 432, margin: 1, days: 14, tz: 'utc', horizon: h, stations: [{ name: 'DK3WG', lat: 52.4, lon: 13.4, src: 'user' }, { name: 'W5UN', lat: 32.3, lon: -97.4, src: 'user' }], dxSel: 0, sites: [], activeSite: null };
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-shots-'));
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'server.js')], { env: Object.assign({}, process.env, { PORT, EME_DATA: dir, EME_TOKEN: 'demo', HOST: '127.0.0.1' }), stdio: 'ignore' });
  fs.mkdirSync(path.join(dir, 'sandbox', 'photos'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'demo-panorama.jpg'), path.join(dir, 'sandbox', 'photos', 'mxkjdsr874km.jpg'));
  await new Promise(r => setTimeout(r, 1500));
  const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const base = 'http://127.0.0.1:' + PORT + '/';
  // Set the demo state before any page loads, so the very first request already carries the right token.
  await ctx.addInitScript(s => { if (!localStorage.getItem('eme-planner-v1-sandbox')) { localStorage.setItem('eme-planner-v1-sandbox', JSON.stringify(s)); localStorage.setItem('eme-sync-sandbox', JSON.stringify({ token: 'demo' })); localStorage.setItem('eme-skyphoto-sandbox', '1'); } }, demoState());
  const shot = async (file, name, wait) => {
    await page.goto(base + file + '?sandbox=1');
    await page.waitForTimeout(wait || 1500);
    await page.evaluate(() => { const b = document.getElementById('sandboxBar'); if (b) b.style.display = 'none'; });
    await page.screenshot({ path: path.join(OUT, name), fullPage: false });
  };
  await page.setViewportSize({ width: 1360, height: 1250 }); await shot('index.html', 'planner.png'); await page.setViewportSize({ width: 1360, height: 900 });
  await shot('obstructions.html', 'obstructions.png');
  await shot('qsomap.html', 'qsomap.png', 2500);
  await browser.close(); server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.error(e); process.exit(1); });
