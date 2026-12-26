const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { fold } = require('./text');

const DEFAULT_DB_PATH = './date/minimall.db';

let dbInstance = null;

function resolveDbPath(customPath) {
  const configuredPath = customPath || process.env.DB_PATH || DEFAULT_DB_PATH;
  return path.isAbsolute(configuredPath)
    ? configuredPath
    : path.resolve(process.cwd(), configuredPath);
}

function initSchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000; -- sync-ul zilnic scrie in timp ce serverul ruleaza

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      first_name TEXT,
      last_name TEXT,
      avatar_data TEXT,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Linkurile trimise pe email. Se pastreaza doar hash-ul tokenului.
    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
      expires_at INTEGER NOT NULL, -- milisecunde (Date.now)
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('products', 'food'))
    );

    CREATE TABLE IF NOT EXISTS stores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      official_url TEXT,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      subcategory TEXT,
      gender TEXT CHECK (gender IN ('femei', 'barbati', 'unisex') OR gender IS NULL),
      image_url TEXT,
      old_price REAL NOT NULL CHECK (old_price > 0),
      new_price REAL NOT NULL CHECK (new_price >= 0 AND new_price <= old_price),
      discount_percent INTEGER NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
      product_url TEXT,
      is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS food_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      offer_type TEXT NOT NULL,
      price REAL CHECK (price IS NULL OR price >= 0),
      discount_percent INTEGER CHECK (discount_percent IS NULL OR discount_percent BETWEEN 0 AND 100),
      expires_at TEXT,
      offer_url TEXT,
      old_price REAL,
      image_url TEXT,
      is_demo INTEGER NOT NULL DEFAULT 1 CHECK (is_demo IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favorite_stores (
      user_id INTEGER NOT NULL,
      store_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, store_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS favorite_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_type TEXT NOT NULL CHECK (item_type IN ('product', 'food_offer')),
      product_id INTEGER,
      food_offer_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (
        (item_type = 'product' AND product_id IS NOT NULL AND food_offer_id IS NULL) OR
        (item_type = 'food_offer' AND food_offer_id IS NOT NULL AND product_id IS NULL)
      ),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (food_offer_id) REFERENCES food_offers(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_favorite_items_user_product
      ON favorite_items(user_id, product_id)
      WHERE product_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_favorite_items_user_food_offer
      ON favorite_items(user_id, food_offer_id)
      WHERE food_offer_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_type TEXT NOT NULL CHECK (item_type IN ('product', 'food_offer')),
      product_id INTEGER,
      food_offer_id INTEGER,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (
        (item_type = 'product' AND product_id IS NOT NULL AND food_offer_id IS NULL) OR
        (item_type = 'food_offer' AND food_offer_id IS NOT NULL AND product_id IS NULL)
      ),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (food_offer_id) REFERENCES food_offers(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_cart_items_user_product
      ON cart_items(user_id, product_id)
      WHERE product_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS idx_cart_items_user_food_offer
      ON cart_items(user_id, food_offer_id)
      WHERE food_offer_id IS NOT NULL;

    -- Un rand doar cand pretul se schimba fata de ultimul salvat.
    CREATE TABLE IF NOT EXISTS price_history (
      product_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      old_price REAL NOT NULL,
      new_price REAL NOT NULL,
      PRIMARY KEY (product_id, day),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
  `);
}

// expired_at: oferta a disparut din magazin, dar o pastram pentru favorite, cos si istoricul de pret
// new_since: prima aparitie, NULL pentru produsele gasite la primul sync al magazinului
// email_verified: implicit 1 pentru conturile create inainte de verificare; inregistrarea scrie explicit 0
const ADDED_COLUMNS = [
  ['users', 'token_version', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1'],
  ['stores', 'synced_at', 'TEXT'],
  ['products', 'expired_at', 'TEXT'],
  ['products', 'new_since', 'TEXT'],
  ['food_offers', 'expired_at', 'TEXT'],
];

function migrateSchema(db) {
  for (const [table, column, type] of ADDED_COLUMNS) {
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type};`);
  }

  const columns = db.prepare('PRAGMA table_info(users)').all();
  const names = new Set(columns.map((c) => c.name));

  if (!names.has('first_name')) {
    db.exec('ALTER TABLE users ADD COLUMN first_name TEXT;');
  }
  if (!names.has('last_name')) {
    db.exec('ALTER TABLE users ADD COLUMN last_name TEXT;');
  }
  if (!names.has('avatar_data')) {
    db.exec('ALTER TABLE users ADD COLUMN avatar_data TEXT;');
  }

  const offerNames = new Set(db.prepare('PRAGMA table_info(food_offers)').all().map((c) => c.name));
  if (!offerNames.has('old_price')) {
    db.exec('ALTER TABLE food_offers ADD COLUMN old_price REAL;');
  }
  if (!offerNames.has('image_url')) {
    db.exec('ALTER TABLE food_offers ADD COLUMN image_url TEXT;');
  }
}

function initDb(customPath) {
  const dbPath = resolveDbPath(customPath);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  initSchema(db);
  migrateSchema(db);
  db.function('fold', { deterministic: true }, fold);
  dbInstance = db;
  return db;
}

function getDb() {
  if (!dbInstance) {
    return initDb();
  }
  return dbInstance;
}

module.exports = {
  initDb,
  getDb,
  resolveDbPath,
};