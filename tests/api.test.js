const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-api-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.JWT_SECRET = 'secret-de-test';
const app = require('../src/server');
const { getDb } = require('../src/db');

let server;

async function call(method, url, { body, token } = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api${url}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}

const register = (email) =>
  call('POST', '/auth/register', { body: { firstName: 'Ana', lastName: 'Pop', email, password: 'parola1' } });

test.before(() => {
  getDb().exec(`
    INSERT INTO categories (id, slug, name, type) VALUES (1, 'haine', 'Haine', 'products'), (2, 'mancare', 'Mancare', 'food');
    INSERT INTO stores (id, category_id, slug, name) VALUES (1, 1, 'zara', 'Zara'), (2, 1, 'hm', 'H&M'), (3, 2, 'kfc', 'KFC');
    INSERT INTO products (id, store_id, name, subcategory, old_price, new_price, discount_percent, new_since, expired_at) VALUES
      (1, 1, 'Geacă scurtă (negru)', 'Geci', 200, 100, 50, datetime('now'), NULL),
      (2, 1, 'Pantofi sport', 'Adidași', 100, 80, 20, datetime('now', '-3 days'), NULL),
      (3, 2, 'Geacă (albastru)', 'Geci', 100, 40, 60, NULL, NULL),
      (4, 2, 'Geacă veche (negru)', 'Geci', 100, 10, 90, NULL, datetime('now'));
    INSERT INTO food_offers (id, store_id, title, offer_type, price) VALUES (1, 3, 'Burger dublu', 'Combo', 20);
    INSERT INTO price_history (product_id, day, old_price, new_price) VALUES (1, '2026-01-01', 200, 70), (1, '2026-01-05', 200, 100);
  `);
  server = app.listen(0);
});

test.after(() => {
  server.close();
  getDb().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cautare in toate magazinele: fara diacritice, culori acordate, subcategorie, mancare, fara expirate', async () => {
  const names = async (q) => (await call('GET', `/products?q=${encodeURIComponent(q)}`)).items.map((i) => i.id);
  assert.deepEqual(await names('geaca'), [3, 1]);
  assert.deepEqual(await names('GEACĂ neagră'), [1]);
  assert.deepEqual(await names('geaca alba'), []); // "alb" nu se potriveste cu "albastru"
  assert.deepEqual(await names('adidasi zara'), [2]);
  const burger = await call('GET', '/products?q=burger');
  assert.deepEqual([burger.total, burger.foodOffers.map((o) => o.store_name)], [0, ['KFC']]);
});

test('produsele unei categorii: filtru pe magazin, noutati, paginare', async () => {
  const all = await call('GET', '/products?category=haine&limit=2');
  assert.deepEqual([all.total, all.pages, all.items.length], [3, 2, 2]);
  assert.deepEqual(all.filters.stores.map((s) => s.slug), ['hm', 'zara']);
  assert.deepEqual((await call('GET', '/products?category=haine&limit=2&page=99')).items.map((i) => i.id), [2]);
  assert.equal((await call('GET', '/products?category=haine&store=hm')).total, 1);
  const fresh = await call('GET', '/products?isNew=1');
  assert.deepEqual(fresh.items.map((i) => [i.id, i.is_new, i.lowest_price]), [[1, true, 70]]);
  assert.equal((await call('GET', '/products?category=mancare')).status, 404);
});

test('prima pagina: cea mai mare reducere din fiecare magazin', async () => {
  const { deals, new_count } = await call('GET', '/highlights');
  assert.deepEqual([deals.map((d) => d.id), new_count], [[3, 1], 1]);
});

test('cont: validare, autentificare, delogare', async () => {
  assert.equal((await call('POST', '/auth/register', { body: { firstName: 'A', lastName: 'Pop', email: 'a@b.ro', password: 'parola1' } })).status, 400);
  assert.equal((await register('gresit')).status, 400);
  assert.equal((await register('cont@test.ro')).status, 201);
  assert.equal((await register('CONT@test.ro')).status, 409);

  assert.equal((await call('GET', '/auth/me')).status, 401);
  const { token, status } = await call('POST', '/auth/login', { body: { email: 'cont@test.ro', password: 'parola1' } });
  assert.equal(status, 200);
  assert.equal((await call('GET', '/auth/me', { token })).user.email, 'cont@test.ro');
  await call('POST', '/auth/logout', { token });
  assert.equal((await call('GET', '/auth/me', { token })).status, 401);
  assert.ok(getDb().prepare('SELECT password_hash FROM users').get().password_hash.startsWith('scrypt:'));
});

test('dupa 5 parole gresite contul se blocheaza temporar, inclusiv cu parola buna', async () => {
  await register('blocat@test.ro');
  const login = (password) => call('POST', '/auth/login', { body: { email: 'blocat@test.ro', password } });
  for (let i = 0; i < 5; i++) assert.equal((await login('gresita')).status, 401);
  assert.equal((await login('parola1')).status, 429);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'cont@test.ro', password: 'parola1' } })).status, 200);
});

test('schimbarea parolei inchide sesiunile vechi, iar stergerea contului sterge si datele lui', async () => {
  const { token: old, user } = await register('parola@test.ro');
  const change = (currentPassword, newPassword, token = old) =>
    call('PATCH', '/auth/password', { token, body: { currentPassword, newPassword } });
  assert.equal((await change('gresita', 'parola2')).status, 403);
  assert.equal((await change('parola1', 'abc')).status, 400);
  assert.equal((await change('parola1', 'parola2')).status, 200);
  assert.equal((await call('GET', '/auth/me', { token: old })).status, 401);

  const { token } = await call('POST', '/auth/login', { body: { email: 'parola@test.ro', password: 'parola2' } });
  await call('POST', '/favorites/items', { token, body: { itemType: 'product', itemId: 1 } });
  assert.equal((await call('DELETE', '/auth/account', { token, body: { password: 'gresita' } })).status, 403);
  assert.equal((await call('DELETE', '/auth/account', { token, body: { password: 'parola2' } })).status, 200);
  assert.equal((await call('GET', '/cart', { token })).status, 401);
  assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM favorite_items WHERE user_id = ?').get(user.id).n, 0);
});

test('oferta expirata ramane in cos si favorite, dar nu intra in total si nu mai poate fi adaugata', async () => {
  const { token } = await register('cos@test.ro');
  for (const productId of [1, 2]) await call('POST', '/cart', { token, body: { productId } });
  await call('POST', '/favorites/items', { token, body: { itemType: 'product', itemId: 2 } });
  getDb().exec("UPDATE products SET expired_at = datetime('now') WHERE id = 2");

  const cart = await call('GET', '/cart', { token });
  assert.deepEqual([cart.items.length, cart.summary.totalQuantity, cart.summary.totalPrice], [2, 1, 100]);
  assert.ok((await call('GET', '/favorites/items', { token })).products[0].expired_at);
  assert.equal((await call('POST', '/cart', { token, body: { productId: 4 } })).status, 404);
  assert.equal((await call('GET', '/stores')).stores.find((s) => s.slug === 'zara').items_count, 1);
});
