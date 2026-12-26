const test = require('node:test');
const assert = require('node:assert/strict');

test('filtrele se pastreaza in link: dus-intors, fara valorile implicite', async () => {
  const { filtersFromQuery, filtersToQuery } = await import('../public/js/store.js');
  const values = { ...filtersFromQuery('', 'products'), q: 'geacă & blugi', subcategory: ['Geci', 'Blugi'], gender: 'femei' };

  const query = filtersToQuery(values, 'products', 3);
  assert.deepEqual(filtersFromQuery(query, 'products'), values);
  assert.equal(new URLSearchParams(query).get('page'), '3');
  assert.equal(filtersToQuery(filtersFromQuery('', 'products'), 'products'), '');
  assert.deepEqual(filtersFromQuery('?offerType=Combo&gender=femei', 'food'), { q: '', offerType: 'Combo', sort: 'expires_asc' });
});
