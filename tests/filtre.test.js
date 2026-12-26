const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-'));
process.env.DB_PATH = path.join(dir, 'test.db');
const app = require('../src/server');
const { getDb } = require('../src/db');

test('filtrare dupa mai multe categorii impreuna cu celelalte filtre', async (t) => {
  const db = getDb();
  db.exec(`
    INSERT INTO categories (id, slug, name, type) VALUES (90, 'test', 'Test', 'products');
    INSERT INTO stores (id, category_id, slug, name, official_url) VALUES (90, 90, 'test', 'Test', 'https://example.com');
  `);
  const insert = db.prepare(
    'INSERT INTO products (store_id, name, subcategory, gender, old_price, new_price, discount_percent) VALUES (90, ?, ?, ?, 200, ?, ?)',
  );
  insert.run('Tricou alb', 'Tricouri', 'femei', 40, 80);
  insert.run('Șosete albe', 'Șosete', 'femei', 10, 95);
  insert.run('Blugi', 'Blugi', 'barbati', 100, 50);
  insert.run('Geacă, iarnă', 'Geci, veste', 'femei', 150, 25);

  const server = app.listen(0);
  t.after(() => {
    server.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const names = async (query) => {
    const res = await fetch(
      `http://127.0.0.1:${server.address().port}/api/stores/test/items?${new URLSearchParams(query)}`,
    );
    return (await res.json()).items.map((item) => item.name);
  };
  const two = [['subcategory', 'Tricouri'], ['subcategory', 'Șosete']];

  assert.equal((await names([])).length, 4);
  assert.deepEqual(await names([['subcategory', 'Blugi']]), ['Blugi']);
  assert.deepEqual(await names([['subcategory', 'Geci, veste']]), ['Geacă, iarnă']);
  assert.deepEqual(await names(two), ['Șosete albe', 'Tricou alb']);
  assert.deepEqual(await names([...two, ['minPrice', '20'], ['maxPrice', '50']]), ['Tricou alb']);
  assert.deepEqual(await names([...two, ['minDiscount', '90']]), ['Șosete albe']);
  assert.deepEqual(await names([...two, ['q', 'tricou'], ['gender', 'femei']]), ['Tricou alb']);
  assert.deepEqual(await names([...two, ['sort', 'price_desc']]), ['Tricou alb', 'Șosete albe']);
});
