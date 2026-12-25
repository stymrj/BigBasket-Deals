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

// Auto search: the lists and the person's own words, each asked once.
const af = src.indexOf('  // Auto search: Hunter runs a list'), at = src.indexOf('  // Scan options are a draft');
if (af < 0 || at < af) throw new Error('auto search code not found in src/deals.js');
const auto = (store, scanInfo = {}) => new Function('store', 'scanInfo', 'PLATFORM', src.slice(af, at) + '\nreturn { autoJobs, blocks, autoPageDone, autoJobDone, AUTO_LISTS, EMPTY_LIMIT };')(store, scanInfo, 'BigBasket');
const all = auto({}), jobs = all.autoJobs(), second = all.AUTO_LISTS[1];
check('auto search: every list is on at first, no search twice', all.AUTO_LISTS.length === 8 && jobs.length === new Set(jobs.map(j => j.q.toLowerCase())).size && jobs.length === all.AUTO_LISTS.reduce((n, l) => n + l[2].length, 0));
check('auto search: own words come first, once, and only picked lists run', auto({ autoLists: [second[0]], autoWords: ' Zebra,  red   zebra , zebra,, ' }).autoJobs().map(j => j.q).join('|') === ['Zebra', 'red zebra', ...second[2]].join('|'));
check('auto search: nothing picked means nothing to run', auto({ autoLists: [], autoWords: ' , ' }).autoJobs().length === 0);
check('auto search: a refusal stops it, an empty answer does not', all.blocks('HTTP 403') && all.blocks('Search HTTP 429') && !all.blocks('') && !all.blocks('HTTP 404') && !all.blocks('HTTP 500'));
let info = {}, queue = [1, 2]; const refusal = auto({ minDisc: 50 }, info);
check('auto search: a refused page empties the queue and keeps the reason', refusal.autoPageDone({}, Object.assign([], { error: 'HTTP 403' }), queue) && !queue.length && /refused the request \(HTTP 403\)/.test(info.blocked));
info = {}; queue = Array(20).fill(1); const dry = auto({ minDisc: 50 }, info);
for (let i = 0; i < dry.EMPTY_LIMIT; i++) dry.autoJobDone({}, queue);
check('auto search: gives up when nothing at all comes back', !queue.length && /delivery location/.test(info.blocked));
check('auto search: a sorted page below the minimum discount is the last one', refusal.autoPageDone({ sorted: true }, [{ disc: 40 }], []) && !refusal.autoPageDone({ sorted: true }, [{ disc: 60 }], []) && !refusal.autoPageDone({ sorted: false }, [{ disc: 40 }], []));

const wanted = ["job.search ? 'ps' : 'pc'", 'job.search ? job.q : job.slug'];
check('the store request carries the typed words', wanted.every(w => src.includes(w)));
check('the box is a form with a Search button', /<form class="search"/.test(src) && /type="submit" class="go"/.test(src));
check('dist is built from this source', dist.includes('livesearch') && dist.includes(src.match(/BUILD = \{ version: '([^']+)'/)[1]));
process.exit(fail);
