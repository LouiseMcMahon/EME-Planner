'use strict';
/* Which files are the app (the "site"): one rule, used by the local server (what it will serve) and the deploy (what it uploads), so a new page or
 * script is picked up by both with nothing to remember.
 *   Top-level *.html and *.css files, and every *.js file in js/. Nothing else: never server/, data/, test/, tools/, infra/ or dotfiles. */
const fs = require('fs'), path = require('path');
const ALLOWED = /^\/([A-Za-z0-9_-]+\.(html|css)|favicon\.ico|js\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.js)$/;

// The site's files as paths relative to the project root ('index.html', 'js/app.js').
function siteFiles(root) {
  const list = (dir, prefix) => fs.readdirSync(path.join(root, dir)).filter(f => ALLOWED.test('/' + prefix + f)).map(f => prefix + f);
  return list('.', '').concat(list('js', 'js/')).sort();
}
module.exports = { ALLOWED, siteFiles };
