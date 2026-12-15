'use strict';
/* Which files are the app (the "site"): one rule, used by the local server (what it will serve) and the deploy (what it uploads), so a new page or
 * script is picked up by both with nothing to remember.
 *   Top-level *.html and *.css files, every *.js file in js/, the bundled libraries (*.js and *.css) in js/vendor/, the camera AI runtime (js/vendor/ort/*.js, *.wasm and the licence *.txt) and its network (models/*.onnx and the licence *.txt: the NVIDIA licence requires a copy to travel with the model). Nothing else: never server/, data/, test/, tools/, infra/ or dotfiles. */
const fs = require('fs'), path = require('path');
const ALLOWED = /^\/([A-Za-z0-9_-]+\.(html|css)|favicon\.ico|js\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.js|js\/vendor\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css)|js\/vendor\/ort\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|wasm|txt)|models\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(onnx|txt))$/;

// The site's files as paths relative to the project root ('index.html', 'js/app.js').
function siteFiles(root) {
  const list = (dir, prefix) => (fs.existsSync(path.join(root, dir)) ? fs.readdirSync(path.join(root, dir)) : []).filter(f => ALLOWED.test('/' + prefix + f)).map(f => prefix + f);
  return list('.', '').concat(list('js', 'js/'), list('js/vendor', 'js/vendor/'), list('js/vendor/ort', 'js/vendor/ort/'), list('models', 'models/')).sort();
}
module.exports = { ALLOWED, siteFiles };
