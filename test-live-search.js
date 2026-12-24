// Regression test: typing a product and pressing Enter must ask the store for it.
// Before, the search box only filtered products a scan had already loaded.
// Run: node test-live-search.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'src', 'deals.js'), 'utf8');
const dist = fs.readFileSync(path.join(__dirname, 'dist', 'deals.js'), 'utf8');
let fail = 0;
const check = (name, ok) => { console.log((ok ? 'ok   ' : 'FAIL ') + name); if (!ok) fail = 1; };

const from = src.indexOf('  // Typed search. A term sent to the store'), to = src.indexOf('  function scanPlan(keyword) {');
if (from < 0 || to < from) throw new Error('search code not found in src/deals.js');
const load = (S, env) => new Function('S', 'store', 'toast', 'scan', 'OFFSITE', 'PLATFORM',
  'let sideOpen = true;\n' + src.slice(from, to) + '\nreturn { minDiscNow, searchActive, searchTerms, matchesSearch, searchJobs, beginScan, searchStore };'
)(S, { minDisc: 30 }, m => env.toasts.push(m), k => env.scans.push(k), !!env.offsite, 'Store');
const state = extra => Object.assign({ q: '', kw: '', tab: 'best', brand: 'Acme', cat: 'Snacks', scanning: false }, extra);

const S = state();
let env = { scans: [], toasts: [] };
const t = load(S, env);
t.searchStore('  atta   flour , rice ');
check('a typed search starts a store search', env.scans.join() === 'atta flour, rice');
check('commas make one request each', t.searchJobs('atta flour, rice').map(j => j.q).join('|') === 'atta flour|rice' && t.searchJobs('atta').every(j => j.search));
t.searchStore('   ');
check('an empty search asks for a word and requests nothing', env.scans.length === 1 && env.toasts.length === 1);

t.beginScan('atta flour');
check('a search shows every discount and drops filters that hide results', t.searchActive() && t.minDiscNow() === 0 && S.tab === 'all' && !S.brand && !S.cat);
S.q = 'atta';
check('editing the box ends the search view', !t.searchActive());
S.q = 'atta flour'; t.beginScan('');
check('the next normal scan restores the discount filter and clears the search', t.minDiscNow() === 30 && !t.searchActive() && S.q === '');

check('match: every word, any order, brand included', t.matchesSearch({ title: 'Whole Wheat Atta', brand: 'Aashirvaad' }, 'atta aashirvaad'));
check('match: a plural finds the singular', t.matchesSearch({ title: 'Running Shoe' }, 'shoes'));
check('match: the category name does not count', !t.matchesSearch({ title: 'Detergent', cat: 'Atta & Dals' }, 'atta'));

env = { scans: [], toasts: [] }; load(state({ scanning: true }), env).searchStore('atta');
check('a search during a scan explains itself', !env.scans.length && env.toasts.length === 1);
env = { scans: [], toasts: [], offsite: true }; load(state(), env).searchStore('atta');
check('a search away from the store explains itself', !env.scans.length && env.toasts.length === 1);

const wanted = ["job.search ? 'ps' : 'pc'", 'job.search ? job.q : job.slug'];
check('the store request carries the typed words', wanted.every(w => src.includes(w)));
check('the box is a form with a Search button', /<form class="search"/.test(src) && /type="submit" class="go"/.test(src));
check('dist is built from this source', dist.includes('livesearch') && dist.includes(src.match(/BUILD = \{ version: '([^']+)'/)[1]));
process.exit(fail);
