// The deploy uploads exactly the files the local server is allowed to serve: never server code, data, tests or settings.
const fs = require('fs'), path = require('path');
const { siteFiles } = require('../tools/infra.js');
let fail = 0;
const check = (name, ok, extra) => { if (!ok) fail++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ': ' + extra : '')); };

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'server.js'), 'utf8');
const ALLOWED = new RegExp(/const ALLOWED = \/(.+)\/;/.exec(src)[1]);
const files = siteFiles();
const bad = files.filter(f => !ALLOWED.test('/' + f));
check('every uploaded file is one the server allows', bad.length === 0, bad.join(', '));
const missing = files.filter(f => !fs.existsSync(path.join(__dirname, '..', f)));
check('every uploaded file exists', missing.length === 0, missing.join(', '));
for (const page of ['index.html', 'scan.html', 'sites.html', 'obstructions.html', 'data.html', 'style.css', 'js/app.js', 'js/sync.js']) check('uploads ' + page, files.includes(page));
check('nothing outside the app is uploaded', !files.some(f => /^((server|data|test|tools|infra|node_modules)\/|\.)/.test(f)));
// Terraform's CloudFront headers must match what the local server sends.
const tfEdge = fs.readFileSync(path.join(__dirname, '..', 'infra', 'modules', 'edge', 'main.tf'), 'utf8');
const csp = /'Content-Security-Policy': "([^"]+)"/.exec(src)[1];
const tfCsp = /\bcsp\s*=\s*"([^"]+)"/.exec(tfEdge);
check('CloudFront CSP is the same as the local server\'s', !!tfCsp && tfCsp[1] === csp);
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('All infra tests passed');
