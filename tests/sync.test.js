const test = require('node:test');
const assert = require('node:assert');
const { mapIstyleSubcategory, buildAltexProductUrl, extractDouglasPrices } = require('../src/sync');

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
