// Builds dist/ (bookmarklet, mobile loader, userscript) and index.html (from src/index.tpl.html).
// Usage: node build.js   (uses terser if available via npx, else ships unminified)
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const PAGES = 'https://satyamraj.in/BigBasket-Deals/';
// Some stores block fetching code from other sites; there the "mobile" copy is the full bookmarklet.
const LOADER_OK = false;
const src = path.join(__dirname, 'src/deals.js');
let code = fs.readFileSync(src, 'utf8');
const version = code.match(/const BUILD = \{ version: '(\d+\.\d+\.\d+)'/)[1];
// The stylesheet is a template string, so terser leaves it alone: squeeze its whitespace first.
code = code.replace(/(const CSS = `)([\s\S]*?)(`;)/, (_, a, css, b) => a + css.replace(/\s*\n\s*/g, '').replace(/\s*([{};,>])\s*/g, '$1').replace(/;}/g, '}') + b);
try {
  code = execSync('npx --yes terser --compress --mangle', { input: code, encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['pipe', 'pipe', 'ignore'] });
  console.log('minified with terser');
} catch (e) {
  code = code.replace(/^\s*\/\/.*$/gm, '').replace(/\n\s*\n/g, '\n');
  console.log('terser unavailable, comments stripped only');
}
// Only `%` (decoded by the browser) and `#` (starts a URL fragment) must be escaped in a javascript: URL.
const toUrl = js => 'javascript:' + js.replace(/%/g, '%25').replace(/#/g, '%23').replace(/\r?\n/g, '%0A');
const bookmarklet = toUrl('(function(){' + code + '})()');
// Loader: a few hundred characters that fetch the latest build from GitHub Pages. The build itself
// toggles a panel of the same version and replaces an older one.
const loader = !LOADER_OK ? bookmarklet : toUrl("(function(){fetch('" + PAGES + "dist/deals.js?t='+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw Error('HTTP '+r.status);return r.text()}).then(function(t){(0,eval)(t)}).catch(function(e){alert('PriceDrop Hunter could not load: '+e.message+'. Try the full bookmarklet or the userscript.')})})()");
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/bookmarklet.txt'), bookmarklet);
fs.writeFileSync(path.join(__dirname, 'dist/loader.txt'), loader);
// The release header lets an open panel check a download before running it.
fs.writeFileSync(path.join(__dirname, 'dist/deals.js'), '/*! BigBasket Deals release: ' + version + ' */\n' + code);
fs.writeFileSync(path.join(__dirname, 'version.json'), JSON.stringify({ version }) + '\n');
// Tampermonkey/Violentmonkey build: loads quietly, adds a floating launcher button.
const header = `// ==UserScript==
// @name         PriceDrop Hunter for BigBasket
// @namespace    bigbasket-deals
// @version      ${version}
// @description  Scan BigBasket categories, rank deals by real savings, and track price drops between scans.
// @match        https://www.bigbasket.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      api.telegram.org
// ==/UserScript==
`;
const launcher = `
(function(){
  if(!window.__BBD__) return;
  // Opened from the install page (#pricedrop): show Hunter straight away.
  if(/pricedrop/.test(location.hash)){ history.replaceState(null,'',location.pathname+location.search); return; }
  // Otherwise start closed: the floating Deals button opens it.
  window.__BBD__.hide();
})();
`;
fs.writeFileSync(path.join(__dirname, 'dist/bigbasket-deals.user.js'), header + code + '\n' + launcher);
const attr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const tpl = fs.readFileSync(path.join(__dirname, 'src/index.tpl.html'), 'utf8');
// Function replacements: a string would treat `$&` / `$'` inside the code as patterns.
fs.writeFileSync(path.join(__dirname, 'index.html'), tpl.replace('__BOOKMARKLET__', () => attr(bookmarklet)).replace('__LOADER__', () => attr(loader)));
console.log('bookmarklet:', (bookmarklet.length / 1024).toFixed(1), 'KB · mobile loader:', loader.length, 'chars');
