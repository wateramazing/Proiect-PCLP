const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  mapIstyleSubcategory, buildAltexProductUrl,
  buildTacoBellImageUrl, extractDouglasPrices, parseKfcOffers, buildBurgerKingOffers,
  toSaleItem, findInditexSaleCategories, parseLppPage, buildBbwName, registerStores, ensureSyncColumns,
  saveStoreProducts, purgeExpired, PRODUCT_FETCHERS, FOOD_FETCHERS,
} = require('../src/sync');
const { STORES } = require('../src/seed');
const { initDb } = require('../src/db');
const { normalizeSubcategory } = require('../src/subcategories');

test('iSTYLE: accesoriile nu intra la iPhone', () => {
  assert.equal(mapIstyleSubcategory('iPhone', 'iPhone 17 Pro'), 'iPhone');
  assert.equal(mapIstyleSubcategory('Husa de protectie', 'Husa pentru iPhone 15'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('Bumper', 'Carcasa Bumper pentru iPhone Air'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('', 'Folie pentru iPhone 15'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('Cantar inteligent', 'Cantar pentru iPhone'), 'Cantar inteligent');
});

test('Taco Bell: pozele au adresa completa', () => {
  assert.equal(buildTacoBellImageUrl({ url: '/uploads/taco.png' }), 'https://api.taco-bell.ro/uploads/taco.png');
  assert.equal(buildTacoBellImageUrl(null), null);
});

test('Altex: linkul contine codul produsului', () => {
  assert.equal(buildAltexProductUrl('casti-jvc', 'CASH1'), 'https://altex.ro/casti-jvc/cpd/CASH1/');
  assert.equal(buildAltexProductUrl('casti-jvc', ''), null);
});

test('Douglas: doar reduceri reale', () => {
  // PRP taiat, dar pretul nu a scazut
  assert.equal(extractDouglasPrices({ price: { value: 100, originalValue: 150, lowestValue: 70 } }), null);
  assert.equal(extractDouglasPrices({ price: { value: 100, originalValue: 150 }, baseContentPrice: { value: 200 } }), null);
  const real = extractDouglasPrices({ price: { value: 75, originalValue: 150, lowestValue: 100 } });
  assert.deepEqual(real, { oldPrice: 100, newPrice: 75, discountPercent: 25 });
});

test('Burger King: pret real, pret vechi doar cand toate produsele au pret', () => {
  const offer = { _id: 'x', title: 'Meniu', description: ['a'], image: 'https://img', combos: [{ plu: 'C', slots: [{ options: [{ plu: 'A' }] }, { minAmount: 2, options: [{ variants: ['B', 'B2'] }] }] }] };
  const [full] = buildBurgerKingOffers([offer, { ...offer, testOnly: true }], new Map([['C', 15], ['A', 10], ['B', 5], ['B2', 6]]));
  assert.deepEqual([full.price, full.old_price, full.discount_percent], [15, 20, 25]);
  const [partial] = buildBurgerKingOffers([offer], new Map([['C', 15], ['A', 30]]));
  assert.deepEqual([partial.old_price, partial.discount_percent], [null, null]);
});

test('KFC: 0 oferte, URL unic fara slug, structura necunoscuta arunca', () => {
  const page = (data) => ({ nodes: [{ data }] });
  assert.deepEqual(parseKfcOffers(page([{ offers: 1 }, { data: 2 }, []])), []);
  const two = parseKfcOffers(page([{ offers: 1 }, { data: 2 }, [3, 4], { id: 5, title: 6 }, { id: 7, title: 6 }, 1, 'Box', 2]));
  assert.notEqual(two[0].offer_url, two[1].offer_url);
  assert.throws(() => parseKfcOffers({ nodes: [] }));
});

test('Magazine noi: doar reduceri reale, cu poza si link', () => {
  const item = { name: 'X', image_url: 'https://img', product_url: 'https://p', oldPrice: 100, newPrice: 75 };
  assert.equal(toSaleItem(item).discount_percent, 25);
  assert.equal(toSaleItem({ ...item, oldPrice: 75 }), null);
  assert.equal(toSaleItem({ ...item, newPrice: NaN }), null);
  assert.equal(toSaleItem({ ...item, oldPrice: 499, newPrice: 99 }), null); // greseala de pret
  assert.equal(toSaleItem({ ...item, product_url: undefined }), null);
});

test('LPP: pretul vechi este minimul pe 30 de zile, nu pretul taiat de magazin', () => {
  const product = {
    id: '1', sku: 'A', name: 'Geacă [nouă] cu "glugă"', price: '1.229,99', final_price: '99,99', historyPrice: 139.99,
    url: 'https://www.cropp.com/ro/ro/geaca', images: { 850: { front: 'https://img' } },
    colorOptions: [{ sku: 'A', isInStock: true, color: { name: 'negru' } }],
  };
  const sold = { ...product, colorOptions: [{ sku: 'A', isInStock: false }] };
  const html = 'x products: [] window.getCatalogData = function() { return { products: ' + JSON.stringify([product, sold]) + ', b: 1 }}';
  const [item, soldOut] = parseLppPage(html, 'cropp', 'femei');
  assert.deepEqual([item.old_price, item.new_price, item.subcategory], [139.99, 99.99, 'Geci']);
  assert.equal(soldOut, null);
  assert.throws(() => parseLppPage('<html></html>', 'cropp', 'femei'));
});

test('Inditex: gaseste categoriile de reduceri dupa nume', () => {
  const tree = [
    { id: 1, name: 'Rochii' },
    { id: 2, name: 'PREțURI SPECIALE', viewCategoryId: 9, subcategories: [{ id: 3, name: 'VIZUALIZARE TOATE' }, { id: 4, name: 'BLUGI' }] },
    { id: 5, name: 'Femei', subcategories: [{ id: 6, name: 'SOLDĂRI', viewCategoryId: 0 }, { id: 7, name: 'Vezi toate' }] },
  ];
  assert.deepEqual(findInditexSaleCategories(tree), [9, 3, 6]);
});

test('Bath & Body Works: parfumul din link intra in nume', () => {
  assert.equal(buildBbwName('Loțiune de corp', 'open-sky-lo-iune-de-corp-8-fl-oz'), 'Loțiune de corp Open Sky');
  assert.equal(buildBbwName('Loțiune de corp', 'alt-link'), 'Loțiune de corp');
});

test('fiecare magazin din lista are sincronizare si apare in baza fara produse demo', () => {
  const synced = [...Object.keys(PRODUCT_FETCHERS), ...Object.keys(FOOD_FETCHERS)].sort();
  assert.deepEqual(STORES.map((s) => s.slug).sort(), synced);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-sync-'));
  const db = initDb(path.join(dir, 'test.db'));
  registerStores(db);
  registerStores(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stores').get().n, STORES.length);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products').get().n, 0);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('subcategorii comune, in romana, pentru toate magazinele', () => {
  const cases = [
    ['haine', 'Heeled ankle boot', 'Botine', 'Ghete & Cizme'],
    ['haine', 'Waistcoat', 'Vesta', 'Sacouri & Costume'],
    ['haine', 'Sweatshirt', '', 'Hanorace & Treninguri'],
    ['haine', 'T shirt', '', 'Tricouri & Topuri'],
    ['haine', 'Pantofi', 'Cizme cowboy', 'Ghete & Cizme'],
    ['haine', 'Ceva nou', 'Rochie midi', 'Rochii & Salopete'],
    ['cosmetice', 'Suport pentru spray de corp', '', 'Accesorii'],
    ['cosmetice', 'Balsam de par', '', 'Îngrijire păr'],
    ['cosmetice', 'Apă de parfum', '', 'Parfumuri'],
    ['tehnologie', 'iPhone', 'iPhone 16', 'iPhone'],
    ['tehnologie', '', '', 'Altele'],
  ];
  for (const [category, raw, name, expected] of cases) {
    assert.equal(normalizeSubcategory(category, raw, name), expected, raw);
  }
});

test('salvare: istoric de pret, produse noi, expirate si revenite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-save-'));
  const db = initDb(path.join(dir, 'test.db'));
  ensureSyncColumns(db);
  registerStores(db);
  const item = (id, price) => ({
    external_id: id, name: 'Set &quot;' + id + '&quot;', subcategory: 'Dress', gender: 'femei', image_url: 'https://i',
    old_price: 100, new_price: price, discount_percent: 100 - price, product_url: 'https://p',
  });
  const get = (id) => db.prepare('SELECT * FROM products WHERE external_id = ?').get(id);
  const history = () => db.prepare('SELECT day, new_price FROM price_history WHERE product_id = ? ORDER BY day').all(get('a').id).map((r) => r.new_price);

  saveStoreProducts(db, 'zara', [item('a', 50), item('b', 50)]);
  assert.deepEqual([get('a').name, get('a').subcategory, get('a').new_since], ['Set "a"', 'Rochii & Salopete', null]);
  db.exec("UPDATE stores SET synced_at = datetime('now'); UPDATE price_history SET day = '2026-01-01'");

  saveStoreProducts(db, 'zara', [item('a', 50), item('c', 50)]);
  assert.deepEqual(history(), [50]); // pret neschimbat: niciun rand nou
  assert.ok(get('c').new_since);
  assert.ok(get('b').expired_at);

  saveStoreProducts(db, 'zara', [item('a', 40), item('b', 50)]);
  assert.deepEqual(history(), [50, 40]);
  assert.deepEqual([get('b').expired_at, get('b').new_since], [null, null]);

  // dupa 90 de zile dispar doar expiratele pe care nu le are nimeni la favorite
  saveStoreProducts(db, 'zara', [item('a', 40)]);
  db.exec("UPDATE products SET expired_at = datetime('now', '-91 days') WHERE expired_at IS NOT NULL");
  db.exec("INSERT INTO users (id, email, username, password_hash) VALUES (1, 'x@x.ro', 'x', 'x')");
  db.prepare("INSERT INTO favorite_items (user_id, item_type, product_id) VALUES (1, 'product', ?)").run(get('b').id);
  purgeExpired(db);
  assert.deepEqual([Boolean(get('a')), Boolean(get('b')), Boolean(get('c'))], [true, true, false]);

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
