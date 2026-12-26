// Unele magazine refuza cererile venite din centre de date (ex. Render). Calculatorul de acasa
// publica ce a descarcat pe ramura "catalog", iar serverul preia de acolo magazinele ramase goale.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const BRANCH = 'catalog';
const FILE = 'catalog.json';
const DEFAULT_URL = `https://raw.githubusercontent.com/wateramazing/Proiect-PCLP/${BRANCH}/${FILE}`;
const TABLES = ['products', 'food_offers'];
// Dupa atat timp preturile nu mai sunt de incredere
const MAX_AGE_DAYS = 14;

function exportCatalog(db) {
  const stores = {};
  for (const store of db.prepare('SELECT id, slug, synced_at FROM stores').all()) {
    const entry = { synced_at: store.synced_at };
    for (const table of TABLES) {
      entry[table] = db
        .prepare(`SELECT * FROM ${table} WHERE store_id = ? AND expired_at IS NULL AND is_demo = 0`)
        .all(store.id)
        .map(({ id, store_id, ...row }) => row);
    }
    if (TABLES.some((table) => entry[table].length > 0)) stores[store.slug] = entry;
  }
  return { stores };
}

// Completeaza doar magazinele fara nicio oferta activa: ce a descarcat serverul singur ramane.
function importCatalog(db, snapshot, now = Date.now()) {
  const imported = [];
  // Numele coloanelor vin dintr-un fisier descarcat, deci sunt acceptate doar cele din tabel
  const columns = Object.fromEntries(TABLES.map((table) => [
    table,
    db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).filter((n) => n !== 'id' && n !== 'store_id'),
  ]));

  for (const [slug, entry] of Object.entries(snapshot.stores)) {
    const store = db.prepare('SELECT id FROM stores WHERE slug = ?').get(slug);
    const age = now - Date.parse(`${String(entry.synced_at).replace(' ', 'T')}Z`);
    if (!store || !(age < MAX_AGE_DAYS * 86400000)) continue;
    const hasItems = TABLES.some((table) =>
      db.prepare(`SELECT 1 FROM ${table} WHERE store_id = ? AND expired_at IS NULL`).get(store.id));
    if (hasItems) continue;

    db.exec('BEGIN');
    try {
      for (const table of TABLES) {
        for (const row of entry[table] || []) {
          const names = columns[table].filter((name) => name in row);
          // OR REPLACE: un rand expirat cu acelasi external_id este inlocuit de cel nou
          db.prepare(`INSERT OR REPLACE INTO ${table} (store_id, ${names.join(', ')}) VALUES (?${', ?'.repeat(names.length)})`)
            .run(store.id, ...names.map((name) => row[name]));
        }
      }
      db.prepare('UPDATE stores SET synced_at = ? WHERE id = ?').run(entry.synced_at, store.id);
      db.exec('COMMIT');
      imported.push(slug);
    } catch (err) {
      db.exec('ROLLBACK');
      console.error(`[catalog ${slug}]`, err.message);
    }
  }
  return imported;
}

// Scrie fisierul intr-un singur commit pe ramura "catalog", fara sa atinga fisierele de lucru.
// Ramura este suprascrisa de fiecare data, ca istoricul sa nu creasca.
function publishCatalog(db) {
  const git = (args, input) => execFileSync('git', args, { input, encoding: 'utf8' }).trim();
  const blob = git(['hash-object', '-w', '--stdin'], JSON.stringify(exportCatalog(db)));
  const tree = git(['mktree'], `100644 blob ${blob}\t${FILE}\n`);
  const commit = git(['commit-tree', tree, '-m', 'Catalog actualizat']);
  git(['push', '--quiet', '--force', 'origin', `${commit}:refs/heads/${BRANCH}`]);
}

async function main() {
  const { initDb } = require('./db');
  const { ensureSyncColumns, registerStores } = require('./sync');
  require('dotenv').config({ quiet: true });
  const db = initDb();
  ensureSyncColumns(db);
  registerStores(db);

  if (process.argv[2] === 'publish') {
    publishCatalog(db);
    console.log(`Catalog publicat pe ramura ${BRANCH}.`);
    return;
  }
  // import, implicit de pe GitHub; se poate da si un fisier local
  const source = process.argv[3] || process.env.CATALOG_URL || DEFAULT_URL;
  let text;
  if (/^https:/.test(source)) {
    const res = await fetch(source, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} la descarcarea catalogului`);
    text = await res.text();
  } else {
    text = fs.readFileSync(source, 'utf8');
  }
  const imported = importCatalog(db, JSON.parse(text));
  console.log(`Magazine preluate din catalogul publicat: ${imported.join(', ') || 'niciunul'}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[EROARE CATALOG]', err.message);
    process.exit(1);
  });
}

module.exports = { exportCatalog, importCatalog, publishCatalog };
