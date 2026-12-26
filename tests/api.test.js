const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimall-api-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.JWT_SECRET = 'secret-de-test';
const app = require('../src/server');
const { getDb, initDb } = require('../src/db');
const mail = require('../src/mail');

let server;
const sent = []; // emailurile "trimise"; niciun test nu foloseste SMTP
mail.sendMail = async (to, message) => {
  sent.push({ to, ...message });
};
const lastToken = () => sent.at(-1).link.split('token=')[1];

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

const register = (email, password = 'parola1') =>
  call('POST', '/auth/register', { body: { firstName: 'Ana', lastName: 'Pop', email, password } });
const verify = (token, password = 'parola1') => call('POST', '/auth/verify-email', { body: { token, password } });
const login = (email, password = 'parola1') => call('POST', '/auth/login', { body: { email, password } });
const createUser = async (email) => {
  await register(email);
  return verify(lastToken());
};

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

test('sortare: reducere, pret si nume; o valoare necunoscuta revine la cea implicita', async () => {
  const ids = async (sort) => (await call('GET', `/products?category=haine&sort=${sort}`)).items.map((i) => i.id);
  assert.deepEqual(await ids('discount_desc'), [3, 1, 2]);
  assert.deepEqual(await ids('price_asc'), [3, 2, 1]);
  assert.deepEqual(await ids('price_desc'), [1, 2, 3]);
  assert.deepEqual(await ids('name_asc'), [3, 1, 2]);
  assert.deepEqual(await ids('inventat'), [3, 1, 2]);
});

test('prima pagina: cea mai mare reducere din fiecare magazin', async () => {
  const { deals, new_count } = await call('GET', '/highlights');
  assert.deepEqual([deals.map((d) => d.id), new_count], [[3, 1], 1]);
});

test('cont: validare, autentificare, delogare', async () => {
  assert.equal((await call('POST', '/auth/register', { body: { firstName: 'A', lastName: 'Pop', email: 'a@b.ro', password: 'parola1' } })).status, 400);
  assert.equal((await register('gresit')).status, 400);
  assert.equal((await register('a@b.ro,victima@b.ro')).status, 400); // o adresa, nu o lista
  assert.equal((await createUser('cont@test.ro')).status, 200);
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
  await createUser('blocat@test.ro');
  const login = (password) => call('POST', '/auth/login', { body: { email: 'blocat@test.ro', password } });
  for (let i = 0; i < 5; i++) assert.equal((await login('gresita')).status, 401);
  assert.equal((await login('parola1')).status, 429);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'cont@test.ro', password: 'parola1' } })).status, 200);
});

test('schimbarea parolei inchide sesiunile vechi, iar stergerea contului sterge si datele lui', async () => {
  const { token: old, user } = await createUser('parola@test.ro');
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

test('contul nou se activeaza doar cu linkul din email si parola', async () => {
  const created = await register('nou@test.ro');
  assert.deepEqual([created.status, created.token, created.user], [201, undefined, undefined]);
  const first = lastToken();
  assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash = ?').get(first).n, 0); // doar hash
  assert.equal((await login('nou@test.ro', 'gresita')).status, 401);
  assert.equal((await login('nou@test.ro')).status, 403);

  assert.equal((await verify('inventat')).status, 400);
  assert.equal((await verify(first, 'gresita')).status, 403);
  assert.equal((await call('POST', '/auth/reset-password', { body: { token: first, newPassword: 'parola9' } })).status, 400);

  // reinregistrarea inlocuieste contul neconfirmat, iar linkul vechi nu mai merge
  assert.equal((await register('nou@test.ro', 'parola2')).status, 201);
  assert.equal((await verify(first)).status, 400);
  await call('POST', '/auth/resend-verification', { body: { email: 'nou@test.ro' } });
  const token = lastToken();
  getDb().exec('UPDATE email_tokens SET expires_at = expires_at - 86400000');
  assert.equal((await verify(token, 'parola2')).status, 400);

  await call('POST', '/auth/resend-verification', { body: { email: 'nou@test.ro' } });
  const active = await verify(lastToken(), 'parola2');
  assert.equal((await call('GET', '/auth/me', { token: active.token })).user.email, 'nou@test.ro');
  assert.equal((await verify(lastToken(), 'parola2')).status, 400); // o singura folosire
  assert.equal((await login('nou@test.ro', 'parola2')).status, 200);
});

test('resetarea parolei: raspuns neutru, link de unica folosinta, sesiuni inchise, limita de emailuri', async () => {
  const { token: session } = await createUser('uitat@test.ro');
  const forgot = (email) => call('POST', '/auth/forgot-password', { body: { email } });
  const reset = (token, newPassword) => call('POST', '/auth/reset-password', { body: { token, newPassword } });

  const before = sent.length;
  const unknown = await forgot('necunoscut@test.ro');
  assert.equal(sent.length, before);
  assert.deepEqual(await forgot('UITAT@test.ro'), unknown);
  assert.equal(sent.at(-1).to, 'uitat@test.ro');

  const token = lastToken();
  assert.equal((await verify(token)).status, 400); // linkul de resetare nu confirma contul
  assert.equal((await reset(token, 'abc')).status, 400);
  assert.equal((await reset(token, 'parola2')).status, 200);
  assert.equal(sent.at(-1).subject, 'Parola a fost schimbată');
  assert.equal((await reset(token, 'parola3')).status, 400);
  assert.equal((await call('GET', '/auth/me', { token: session })).status, 401);
  assert.equal((await login('uitat@test.ro')).status, 401);
  assert.equal((await login('uitat@test.ro', 'parola2')).status, 200);

  // 5 emailuri pe ora pentru o adresa, la fel si cand nu are cont
  for (let i = 0; i < 4; i++) assert.equal((await forgot('necunoscut@test.ro')).status, 200);
  assert.equal((await forgot('necunoscut@test.ro')).status, 429);
});

test('daca emailul nu pleaca, inregistrarea spune asta si poate fi reluata', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(mail, 'sendMail', async () => { throw new Error('SMTP oprit'); }, { times: 1 });
  assert.equal((await register('smtp@test.ro')).status, 502);
  assert.equal((await register('smtp@test.ro')).status, 201);
});

test('conturile create inainte de verificarea prin email raman active', () => {
  const file = path.join(dir, 'vechi.db');
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, username TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT);
    INSERT INTO users (email, username, password_hash) VALUES ('vechi@test.ro', 'Vechi', 'x');`);
  old.close();
  const main = getDb();
  const migrated = initDb(file);
  assert.equal(migrated.prepare('SELECT email_verified FROM users').get().email_verified, 1);
  migrated.close();
  assert.ok(main.isOpen);
  initDb(process.env.DB_PATH);
  main.close();
});

test('oferta expirata ramane in cos si favorite, dar nu intra in total si nu mai poate fi adaugata', async () => {
  const { token } = await createUser('cos@test.ro');
  for (const productId of [1, 2]) await call('POST', '/cart', { token, body: { productId } });
  await call('POST', '/favorites/items', { token, body: { itemType: 'product', itemId: 2 } });
  getDb().exec("UPDATE products SET expired_at = datetime('now') WHERE id = 2");

  const cart = await call('GET', '/cart', { token });
  assert.deepEqual([cart.items.length, cart.summary.totalQuantity, cart.summary.totalPrice], [2, 1, 100]);
  assert.ok((await call('GET', '/favorites/items', { token })).products[0].expired_at);
  assert.equal((await call('POST', '/cart', { token, body: { productId: 4 } })).status, 404);
  assert.equal((await call('GET', '/stores')).stores.find((s) => s.slug === 'zara').items_count, 1);
});

test('favorite si cos: cer cont; adaugare, cantitati, total si stergere', async () => {
  assert.equal((await call('GET', '/cart')).status, 401);
  assert.equal((await call('GET', '/favorites/items')).status, 401);
  const { token } = await createUser('fav@test.ro');

  const add = (itemType, itemId) => call('POST', '/favorites/items', { token, body: { itemType, itemId } });
  assert.equal((await add('product', 1)).status, 201);
  assert.equal((await add('product', 1)).alreadyFavorite, true);
  assert.equal((await add('food_offer', 1)).status, 201);
  assert.equal((await add('altceva', 1)).status, 400);
  assert.equal((await call('GET', '/favorites/items', { token })).total, 2);
  assert.equal((await call('DELETE', '/favorites/items/product/1', { token })).status, 200);
  assert.equal((await call('DELETE', '/favorites/items/product/1', { token })).status, 404);

  assert.equal((await call('POST', '/favorites/stores', { token, body: { storeId: 1 } })).status, 201);
  assert.equal((await call('GET', '/favorites/stores', { token })).total, 1);
  assert.equal((await call('DELETE', '/favorites/stores/1', { token })).total, 0);

  const cartAdd = (body) => call('POST', '/cart', { token, body });
  assert.equal((await cartAdd({ productId: 1 })).status, 201);
  assert.equal((await cartAdd({ productId: 1, quantity: 2 })).summary.totalQuantity, 3);
  assert.equal((await cartAdd({ productId: 3, quantity: 0 })).status, 400);
  const { summary } = await cartAdd({ productId: 3 });
  assert.deepEqual([summary.totalPrice, summary.totalOriginalPrice, summary.totalSavings], [340, 700, 360]);
  assert.equal((await call('PATCH', '/cart/1', { token, body: { quantity: 100 } })).status, 400);
  assert.equal((await call('PATCH', '/cart/1', { token, body: { quantity: 1 } })).summary.totalPrice, 140);
  assert.equal((await call('DELETE', '/cart/1', { token })).items.length, 1);
  assert.equal((await call('DELETE', '/cart', { token })).items.length, 0);
});
