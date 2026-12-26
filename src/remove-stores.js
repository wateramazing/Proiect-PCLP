// Sterge magazinele scoase din aplicatie, cu produsele, ofertele, cosul si favoritele lor.
const fs = require('node:fs');
require('dotenv').config();
const { initDb, resolveDbPath } = require('./db');

const REMOVED_STORES = ['adidas', 'samsung', 'media-galaxy', 'sephora', 'mcdonalds', 'subway'];

const dbPath = resolveDbPath();
if (!fs.existsSync(dbPath)) {
  console.log(`Nu exista baza de date la ${dbPath}. Nimic de sters.`);
  process.exit(0);
}

const db = initDb(); // activeaza foreign_keys, deci stergerea se propaga in cascada
const placeholders = REMOVED_STORES.map(() => '?').join(', ');
const found = db
  .prepare(`SELECT slug FROM stores WHERE slug IN (${placeholders})`)
  .all(...REMOVED_STORES);

if (found.length === 0) {
  console.log('Magazinele sunt deja sterse.');
  process.exit(0);
}

const backupPath = `${dbPath}.backup-${Date.now()}.db`;
db.prepare('VACUUM INTO ?').run(backupPath);
db.prepare(`DELETE FROM stores WHERE slug IN (${placeholders})`).run(...REMOVED_STORES);
console.log(`Sterse: ${found.map((s) => s.slug).join(', ')}. Backup: ${backupPath}`);
