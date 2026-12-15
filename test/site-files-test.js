// server/site-files.js: the one rule for which files are the app, so new pages and scripts are served and deployed without a list to update.
// Run: node test/site-files-test.js
const fs = require('fs'), os = require('os'), path = require('path');
const { ALLOWED, siteFiles } = require('../server/site-files.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eme-site-'));
fs.mkdirSync(path.join(root, 'js')); fs.mkdirSync(path.join(root, 'server')); fs.mkdirSync(path.join(root, 'data'));
for (const f of ['index.html', 'brand-new-page.html', 'style.css', 'favicon.ico', 'js/app.js', 'js/brand-new.js', 'package.json', 'README.md', 'playwright.config.js', '.env', 'server/server.js', 'data/state.json', 'js/notes.txt', 'js/.hidden.js', 'start-server.ps1']) fs.writeFileSync(path.join(root, f), 'x');
check('a new page or script is picked up with nothing added anywhere', siteFiles(root).join() === 'brand-new-page.html,favicon.ico,index.html,js/app.js,js/brand-new.js,style.css', siteFiles(root).join());
fs.mkdirSync(path.join(root, 'js', 'vendor')); for (const f of ['lib.js', 'lib.css', 'LICENSE.txt', 'lib.map']) fs.writeFileSync(path.join(root, 'js', 'vendor', f), 'x');
check('bundled libraries (js and css only) in js/vendor are included', siteFiles(root).filter(f => f.startsWith('js/vendor/')).join() === 'js/vendor/lib.css,js/vendor/lib.js', siteFiles(root).join());
check('the serving rule accepts js/vendor js and css, and nothing deeper or of another type', ['/js/vendor/driver.js.iife.js', '/js/vendor/driver.css'].every(p => ALLOWED.test(p)) && ['/js/vendor/x.txt', '/js/vendor/a/b.js', '/js/vendor/../server/server.js', '/js/vendor/.hidden.js'].every(p => !ALLOWED.test(p)));
check('config, docs, dotfiles, server, data and other file types are never included', !siteFiles(root).some(f => /package|README|config|\.env|server|data|notes|ps1|hidden|LICENSE|\.map/.test(f)));
check('the serving rule accepts pages, styles and js/ scripts only', ['/index.html', '/style.css', '/favicon.ico', '/js/a-b.js'].every(p => ALLOWED.test(p)));
check('the serving rule refuses everything else, and path tricks', ['/', '/server/server.js', '/data/state.json', '/package.json', '/js/../server/server.js', '/js/sub/x.js', '/..%2Fx.html', '/a/b.html', '/.env', '/index.html/', '/x.html\n'].every(p => !ALLOWED.test(p)));
fs.rmSync(root, { recursive: true });
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All site-file tests passed');
