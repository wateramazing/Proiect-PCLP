const test = require('node:test');
const assert = require('node:assert/strict');

test('paginarea produselor: felii, limite si "Toate"', async () => {
  const { paginate } = await import('../public/js/store.js');
  const items = Array.from({ length: 50 }, (_, i) => i);

  assert.deepEqual(paginate(items, 1, 24).visible, items.slice(0, 24));
  assert.deepEqual(paginate(items, 3, 24), { pages: 3, current: 3, visible: [48, 49] });
  assert.equal(paginate(items, 9, 24).current, 3);
  assert.deepEqual(paginate(items, 2, 0), { pages: 1, current: 1, visible: items });
  assert.deepEqual(paginate([], 1, 24), { pages: 1, current: 1, visible: [] });
});
