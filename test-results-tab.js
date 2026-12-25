// Regression test: sample listing-svc payload -> parser -> real card() render.
// Fixture (7 top-level products, one with 2 child variants) must parse to
// 9 products and render 9 cards in the results grid.
// Also covers: self-test, CSV/JSON serialise, multi-keyword search,
// generic-walk fallback for unfamiliar nesting.
// Usage: node test-results-tab.js   (paths are relative to this file)
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'src', 'deals.js'), 'utf8');

// Stubs for the helpers card() needs (unit price is not set by extract, so
// unitLabel is never called here; spark/ic are stubbed the same way).
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const ic = () => '';
const spark = () => '';

function slice(startMark, endMark, name) {
  const a = src.indexOf(startMark), b = src.indexOf(endMark, a);
  if (a < 0 || b < 0) throw new Error('could not find ' + name + ' in src/deals.js');
  return src.slice(a, b);
}
// Parser slice: price -> fetchPage (covers normalise, walkProducts,
// SELFTEST + selfTest, extract). serialise slice and matchQuery slice likewise.
eval(slice('  const price = ', '  async function fetchPage', 'parser'));
// byDisc is a const in src, so a plain eval() would scope it to the eval
// itself: capture the comparator expression instead of the declaration.
const byDisc = eval(slice('  const byDisc = ', '  function bestView', 'byDisc').replace(/^\s*const byDisc =\s*/, '').replace(/;\s*$/, ''));
eval(slice('  function card(p, fav, qtyMap) {', '  const byDisc = ', 'card'));
eval(slice('  function listItems() {', '  function render() {', 'shopping list'));
eval(slice('  function listText() {', '  // Add products from any source', 'serialise'));
eval(slice('  // Comma separates OR groups', '  function filtered() {', 'matchQuery'));

let failures = 0;
const check = (label, ok, extra) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (extra !== undefined ? ' — ' + extra : ''));
  if (!ok) failures++;
};

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-api.json'), 'utf8'));
const items = extract(fixture, 'Test');
check('parser returns 9 products (7 + 2 child variants)', items.length === 9, 'got ' + items.length);
check('every product has title/price/mrp/url', items.every(p => p.title && p.price > 0 && p.mrp >= p.price && /^https:\/\/www\.bigbasket\.com/.test(p.url)));
const byTitle = t => items.find(p => p.title === t);
check('child variants parsed on their own (not merged/dropped)', items.filter(p => /Fortune Oil/.test(p.title)).length === 3);
check('nested availability.button_state marks out-of-stock', byTitle('Test OOS Dal · 1 kg') && byTitle('Test OOS Dal · 1 kg').inStock === false);
check('avail_status 002 marks out-of-stock', byTitle('Test Gone Sugar · 1 kg') && byTitle('Test Gone Sugar · 1 kg').inStock === false);
check('missing image falls back to placeholder', byTitle('Test No Image Rice · 5 kg') && byTitle('Test No Image Rice · 5 kg').img === 'https://www.bigbasket.com/static/images/default.jpg');
check('missing id falls back to title|price', items.some(p => p.id === 'Test No ID Product|50'));
check('zero selling price falls back to MRP', byTitle('Test Zero SP Milk · 1 L') && byTitle('Test Zero SP Milk · 1 L').price === 90);
check('out-of-stock items flagged, not dropped', items.filter(p => !p.inStock).length === 2);
check('tail discount recorded', items.tailDisc === items[items.length - 1].disc && items.totalFound === 9, 'tailDisc=' + items.tailDisc);

// Fallback: products nested under an unfamiliar key (no tabs/product_info).
const oddShape = { data: { list: { entries: [{ id: 301, desc: 'Test Fallback Dal', w: '1 kg', pricing: { discount: { mrp: 110, prim_price: { sp: 55 } } }, absolute_url: '/pd/301', availability: { avail_status: '001' } }] } } };
check('generic-walk fallback parses unfamiliar nesting', extract(oddShape, 'Test').length === 1);

// Highest-discount fixture: 85-95% items plus the shapes that used to drop them.
// The 10% trailing child variant must not decide paging; the object prices,
// the bare prim_price and the prim_price MRP must all parse to real discounts.
const hd = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-high-discount.json'), 'utf8'));
const hi = extract(hd, 'Test');
check('high-discount fixture parses 10 products (8 top-level + 2 child variants)', hi.length === 10, 'got ' + hi.length);
const byHd = t => hi.find(p => p.title === t);
check('object-wrapped mrp/sp parses (85%)', byHd('HD Object Price Tea 85 · 250 g') && byHd('HD Object Price Tea 85 · 250 g').disc === 85 && byHd('HD Object Price Tea 85 · 250 g').price === 150 && byHd('HD Object Price Tea 85 · 250 g').mrp === 1000);
check('bare prim_price number parses as selling price (90%)', byHd('HD Bare Prim Price Coffee 90 · 100 g') && byHd('HD Bare Prim Price Coffee 90 · 100 g').disc === 90 && byHd('HD Bare Prim Price Coffee 90 · 100 g').price === 99 && byHd('HD Bare Prim Price Coffee 90 · 100 g').mrp === 990);
check('MRP inside prim_price parses (85%)', byHd('HD Prim MRP Dal 85 · 1 kg') && byHd('HD Prim MRP Dal 85 · 1 kg').disc === 85 && byHd('HD Prim MRP Dal 85 · 1 kg').price === 150 && byHd('HD Prim MRP Dal 85 · 1 kg').mrp === 1000);
check('out-of-stock 90% item still flagged, not dropped', byHd('HD Out Of Stock Ghee 90 · 1 L') && byHd('HD Out Of Stock Ghee 90 · 1 L').inStock === false);
check('tail discount is the top-level minimum (70), not the trailing 10% child', hi.tailDisc === 70, 'tailDisc=' + hi.tailDisc);
check('paging continues past page 1 (tail 70 >= 20)', hi.more === true);
// Best deals: the same byDisc order the Best tab renders, minDisc 30 + in stock.
const best = hi.filter(p => p.inStock && p.disc >= 30).slice().sort(byDisc);
check('highest-discount item sorts first for Best deals', best[0] && best[0].title === 'HD Clearance Mixer 95 · 1 pc' && best[0].disc === 95);
const bestHtml = best.slice(0, 12).map(p => card(p, false, {})).join('');
check('Best-deals grid renders the 95% item first', bestHtml.indexOf('HD Clearance Mixer 95') !== -1 && bestHtml.indexOf('HD Clearance Mixer 95') < bestHtml.indexOf('HD String MRP Rice 90'));
check('Best-deals grid shows the 95% badge', bestHtml.includes('95% OFF'));

// Render: the real card() must emit one <article class="card" per product.
const gridHtml = items.map(p => card(p, false, {})).join('');
const cards = (gridHtml.match(/<article class="card/g) || []).length;
console.log('Cards rendered:', cards);
check('cards rendered equals input count', cards === 9, cards + ' of 9');
check('card shows first title', gridHtml.includes('Test Tata Salt'));
check('card shows discount badge', gridHtml.includes('50% OFF'));
check('card shows price', gridHtml.includes('₹60'));

// Self-test button path (same function the sidebar calls).
const st = selfTest();
console.log('selfTest():', JSON.stringify(st));
check('self-test passes', st.pass && st.got === 3 && st.total === 3);

// Export serialisers.
const s2 = serialise(items);
check('CSV has header + 9 rows', s2.csv.split('\n').length === 10);
check('JSON parses to 9 objects', JSON.parse(s2.json).length === 9);
check('JSON keeps discount field', JSON.parse(s2.json)[0].discountPct === items[0].disc);

// Multi-keyword search: comma = OR, spaces = AND inside a group.
const salt = { title: 'Test Tata Salt · 1 kg', cat: 'Staples' };
check('search: single word matches', matchQuery(salt, 'salt') === true);
check('search: comma is OR', matchQuery(salt, 'rice, salt') === true);
check('search: spaces are AND', matchQuery(salt, 'salt rice') === false);
check('search: empty query matches all', matchQuery(salt, '') === true);
const brandOnly = { title: 'Iodised Salt · 1 kg', brand: 'Tata', cat: 'Staples' };
check('search: brand metadata matches without appearing in the title', matchQuery(brandOnly, 'tata salt') === true);

const prefs = { favs: [], hidden: [], stock: '', minDisc: 0, maxPrice: 0, sort: 'disc' };
const filters = { products: new Map(), tab: 'best' };
const { unitOf, filtered, SORTS } = new Function('store', 'S', 'byDisc',
  src.match(/  const minDiscNow = .*\n  const (?:maxPriceNow|bandNow) = .*\n  const searchActive = .*\n/)[0] + slice('  const UNITS = ', '  // ───────────────────────── UI', 'deal filters') + '\nreturn { unitOf, filtered, SORTS };'
)(prefs, filters, byDisc);
const filterItems = extract({ products: [
  { id: 'a', name: 'Everyday Atta', brand: { name: 'Farm Fresh' }, w: '2 × 500 g', sp: 100, mrp: 200 },
  { id: 'b', name: 'Whole Wheat Atta', brand: { name: 'Farm Fresh' }, pack_desc: '500 g', sp: 50, mrp: 250, availability: { avail_status: '002' } },
  { id: 'c', name: 'Semolina', brand: { name: 'Farm Fresh' }, w: '1 kg', sp: 80, mrp: 200 }
] }, 'Staples & Oil › Foodgrains').concat(extract({ products: [
  { id: 'd', name: 'Orange Juice', brand: { name: 'Juicy' }, w: '1 L', sp: 49, mrp: 100 },
  { id: 'e', name: 'Juice Box', brand: { name: 'Juicy' }, w: '200 ml x 4', sp: 40, mrp: 100 },
  { id: 'f', name: 'Snack', sp: 99.99, mrp: 200 }
] }, 'Beverages › Beverages'));
for (const p of filterItems) { p.unit = unitOf(p.pack); filters.products.set(p.id, p); }
const ids = () => filtered().map(p => p.id).join(',');
check('filters: pack labels and both multipack formats use API pack metadata',
  filterItems[1].pack === '500 g' && filterItems[0].unit.qty === 1 && filterItems[4].unit.qty === .8);
Object.assign(filters, { cat: 'Staples & Oil', brand: 'Farm Fresh', unit: 'kg', pack: '2 × 500 g', priceBand: 'under250' });
Object.assign(prefs, { minDisc: 50, stock: 'in' });
check('filters: category, brand, unit, pack, price, discount and stock compose on Best deals', ids() === 'a');
Object.assign(filters, { pack: '', priceBand: 'under100' });
check('filters: exact ₹100 goes in the next price band', ids() === 'c');
prefs.stock = 'out';
check('filters: out-of-stock groceries can be shown on their own', ids() === 'b');
Object.assign(prefs, { stock: '', minDisc: 0, sort: 'unit' });
Object.assign(filters, { cat: '', brand: '', unit: '', priceBand: '' });
check('filters: unit-price sort compares only like units and puts unknown packs last', ids() === 'c,a,b,d,e,f');
check('filters: unit-price sort has a compact label', SORTS.unit[0] === 'Unit price');
Object.assign(filters, { priceBand: 'under100', unit: 'L' });
check('filters: unit-price sort can be narrowed to liquid packs', ids() === 'd,e');
Object.assign(filters, { priceBand: 'under100', unit: '' });
check('filters: fractional prices below a band boundary remain included', ids().split(',').includes('f'));

const handlers = {};
const events = { addEventListener(k, fn) { handlers[k] = fn; }, getElementById() { return null; } };
new Function('root', 'store', 'S', 'render',
  slice("  root.addEventListener('change'", "  document.addEventListener('keydown'", 'filter and view events')
)(events, prefs, filters, () => {});
const click = (act, data) => handlers.click({ target: { closest: () => ({ dataset: { act, ...data } }) } });
Object.assign(filters, { tab: 'best', priceBand: '' });
prefs.favs = ['d'];
click('seeall', { id: 'Staples & Oil' });
check('filters: See all drills down to its category', filters.tab === 'all' && ids() === 'c,a,b');
click('tab', { v: 'saved' });
check('filters: Saved includes other categories after leaving See all', ids() === 'd');
click('tab', { v: 'best' });
check('filters: Best deals includes other categories after leaving See all', ids() === 'c,a,b,d,e,f');
click('seeall', { id: 'Staples & Oil' });
handlers.change({ target: { dataset: { in: 'cat' }, value: 'Beverages' } });
click('tab', { v: 'best' });
check('filters: an explicit category overrides See all and persists across tabs', ids() === 'd,e,f');

const initialSelect = { tagName: 'SELECT', dataset: { in: 'stock' } };
let replacement, rendered;
const renderRoot = {
  activeElement: initialSelect,
  getElementById() { return null; },
  querySelector(sel) { return sel === 'select[data-in="stock"]' ? replacement : null; }
};
const renderApp = {
  set innerHTML(value) {
    rendered = value;
    renderRoot.activeElement = null;
    replacement = { focus() { renderRoot.activeElement = this; } };
  }
};
const empty = () => '';
new Function('root', 'app', 'store', 'S', 'esc', 'PLATFORM', 'OFFSITE', 'ic', 'sideOpen', 'sidebar', 'mainView', 'drawer',
  "const BUILD = { version: '0.0.0' }, updateVersion = '';\n" + slice('  function render() {', '  let rq =', 'render focus') + '\nrender();'
)(renderRoot, renderApp, { theme: 'light', list: { a: 2 }, tg: {} }, {}, esc, 'BigBasket', false, ic, false, empty, empty, empty);
check('filters: a render restores focus to the replacement dropdown', renderRoot.activeElement === replacement);
check('shopping list: header control has a name that includes item count', /<button[^>]+data-act="panel"[^>]+aria-label="Shopping list \(2 items\)"/.test(rendered));

const cached = items[0];
const store = { list: { [cached.id]: 2 }, _cache: { [cached.id]: cached } };
const S = { products: new Map(), panel: true };
check('shopping list: cached items remain available without a current scan', listItems()[0][0] === cached);
check('shopping list: cached item links work in the drawer and copied list', drawer().includes(`href="${esc(cached.url)}"`) && listText().includes(cached.url));

for (const p of items.slice(1, 3)) { store.list[p.id] = 1; store._cache[p.id] = p; }
let opened = 0, popupHint = '', destination;
const toast = msg => { popupHint = msg; };
const window = { open(...args) {
  if (args.join() !== 'about:blank,_blank' || opened++) return null;
  return { opener: window, location: { replace(url) { destination = url; } } };
} };
openListLinks();
check('shopping list: Open all navigates successful tabs', destination === cached.url);
check('shopping list: Open all reports blocked tabs', popupHint === 'Browser blocked 2 tabs — allow popups or click items individually');

if (failures) { console.log('FAIL: ' + failures + ' check(s) failed'); process.exit(1); }
console.log('PASS: all 9 cards render');
