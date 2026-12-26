const test = require('node:test');
const assert = require('node:assert');
const { mapIstyleSubcategory, buildAltexProductUrl, extractDouglasPrices, parseKfcOffers, buildBurgerKingOffers } = require('../src/sync');

test('iSTYLE: accesoriile nu intra la iPhone', () => {
  assert.equal(mapIstyleSubcategory('iPhone', 'iPhone 17 Pro'), 'iPhone');
  assert.equal(mapIstyleSubcategory('Husa de protectie', 'Husa pentru iPhone 15'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('Bumper', 'Carcasa Bumper pentru iPhone Air'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('', 'Folie pentru iPhone 15'), 'Accesorii');
  assert.equal(mapIstyleSubcategory('Cantar inteligent', 'Cantar pentru iPhone'), 'Cantar inteligent');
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
