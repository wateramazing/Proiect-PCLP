const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { initDb } = require('../src/db');
const { ensureSyncColumns, registerStores } = require('../src/sync');
const { exportCatalog, importCatalog } = require('../src/catalog-snapshot');

test('catalog publicat: completeaza doar magazinele goale, cu date recente', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-catalog-'));
  const open = (name) => {
    const db = initDb(path.join(dir, name));
    ensureSyncColumns(db);
    registerStores(db);
    return db;
  };
  const home = open('acasa.db');
  const server = open('server.db');
  t.after(() => {
    home.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const add = (db, slug, name) => db.prepare(`INSERT INTO products (store_id, name, old_price, new_price, discount_percent, is_demo, external_id)
    VALUES ((SELECT id FROM stores WHERE slug = ?), ?, 100, 50, 50, 0, ?)`).run(slug, name, name);
  add(home, 'zara', 'rochie');
  add(home, 'hm', 'de acasa');
  add(home, 'bershka', 'veche');
  add(server, 'hm', 'de pe server');
  home.exec("UPDATE stores SET synced_at = '2026-12-26 06:00:00'; UPDATE stores SET synced_at = '2026-12-01 06:00:00' WHERE slug = 'bershka'");

  const snapshot = JSON.parse(JSON.stringify(exportCatalog(home)));
  const now = Date.parse('2026-12-27T00:00:00Z');
  assert.deepEqual(importCatalog(server, snapshot, now), ['zara']);
  assert.deepEqual(server.prepare('SELECT name FROM products ORDER BY name').all().map((r) => r.name), ['de pe server', 'rochie']);
  assert.equal(server.prepare("SELECT synced_at FROM stores WHERE slug = 'zara'").get().synced_at, '2026-12-26 06:00:00');
  assert.deepEqual(importCatalog(server, snapshot, now), []);
});
