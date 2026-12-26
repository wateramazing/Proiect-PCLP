const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config();
﻿const { initDb } = require('./db');
const { CATEGORIES, STORES } = require('./seed');
const { normalizeSubcategory } = require('./subcategories');

const REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Referer: 'https://www.zara.com/ro/ro/',
};

// Adauga aici si alte categorii Zara (ex. Barbati) cand gasesti category ID-ul in Chrome
const ZARA_FEEDS = [
  { url: 'https://www.zara.com/ro/ro/category/2419737/products?ajax=true', defaultGender: 'femei' },
  { url: 'https://www.zara.com/ro/ro/category/2436823/products?ajax=true', defaultGender: 'barbati' },
];

function ensureSyncColumns(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  const names = new Set(cols.map((c) => c.name));

  if (!names.has('external_id')) {
    db.exec('ALTER TABLE products ADD COLUMN external_id TEXT;');
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_products_store_external
      ON products(store_id, external_id)
      WHERE external_id IS NOT NULL;
  `);
}

function toReadableTitle(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const lower = clean.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function mapZaraGender(sectionName, fallback) {
  const s = String(sectionName || '').toUpperCase();
  if (s === 'WOMAN') return 'femei';
  if (s === 'MAN') return 'barbati';
  if (s === 'UNISEX') return 'unisex';
  return fallback || 'unisex';
}

function extractZaraImage(component) {
  const media = component.xmedia?.[0] || component.detail?.colors?.[0]?.xmedia?.[0] || null;
  if (!media) return null;
  if (typeof media.url === 'string' && media.url.trim() !== '') {
    return media.url.replace('{width}', '563');
  }
  if (typeof media.extraInfo?.deliveryUrl === 'string' && media.extraInfo.deliveryUrl.trim() !== '') {
    return media.extraInfo.deliveryUrl;
  }
  return null;
}

function extractZaraProductUrl(component) {
  const keyword = component.seo?.keyword;
  const seoId = component.seo?.seoProductId;
  if (keyword && seoId) {
    return `https://www.zara.com/ro/ro/${keyword}-p${seoId}.html`;
  }
  return 'https://www.zara.com/ro/ro/';
}

async function fetchZaraProducts() {
  const items = [];
  const seen = new Set();

  for (const feed of ZARA_FEEDS) {
    const res = await fetch(feed.url, { headers: REQUEST_HEADERS });
    if (!res.ok) {
      throw new Error(`Zara a raspuns cu status ${res.status} pentru ${feed.url}`);
    }

    const data = await res.json();
    const groups = Array.isArray(data.productGroups) ? data.productGroups : [];

    for (const group of groups) {
      for (const el of group.elements || []) {
        for (const c of el.commercialComponents || []) {
          if (!c || !c.id || !c.name) continue;

          const externalId = `zara-${c.id}`;
          if (seen.has(externalId)) continue;

          const newPriceRaw = Number(c.price);
          const oldPriceRaw = Number(c.oldPrice);
          if (!Number.isFinite(newPriceRaw) || !Number.isFinite(oldPriceRaw)) continue;
          if (newPriceRaw <= 0 || oldPriceRaw <= newPriceRaw) continue;

          const newPrice = Number((newPriceRaw / 100).toFixed(2));
          const oldPrice = Number((oldPriceRaw / 100).toFixed(2));
          const discountPercent = Math.min(
            100,
            Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
          );
          if (discountPercent <= 0) continue;

          seen.add(externalId);
          items.push({
            external_id: externalId,
            name: toReadableTitle(c.name),
            subcategory: c.familyName ? toReadableTitle(c.familyName.replaceAll('-', ' ')) : 'Altele',
            gender: mapZaraGender(c.sectionName, feed.defaultGender),
            image_url: extractZaraImage(c),
            old_price: oldPrice,
            new_price: newPrice,
            discount_percent: discountPercent,
            product_url: extractZaraProductUrl(c),
          });
        }
      }
    }
  }

  return items;
}

function saveStoreProducts(db, storeSlug, items) {
  const store = db
    .prepare('SELECT s.id, s.name, s.synced_at, c.slug AS category FROM stores s JOIN categories c ON c.id = s.category_id WHERE s.slug = ?')
    .get(storeSlug);
  if (!store) {
    throw new Error(`Magazinul "${storeSlug}" nu exista in tabela stores.`);
  }
  if (items.length === 0) {
    throw new Error(`Nu am primit niciun produs redus pentru ${store.name}. Nu modific baza de date.`);
  }

  const findStmt = db.prepare('SELECT id FROM products WHERE store_id = ? AND external_id = ?');
  const insertStmt = db.prepare(`
    INSERT INTO products
      (store_id, external_id, name, subcategory, gender, image_url, old_price, new_price, discount_percent, product_url, new_since, is_demo)
    VALUES
      (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END, 0)
  `);
  const updateStmt = db.prepare(`
    UPDATE products
    SET name = ?, subcategory = ?, gender = ?, image_url = ?, old_price = ?, new_price = ?, discount_percent = ?, product_url = ?, is_demo = 0, expired_at = NULL
    WHERE id = ?
  `);
  const historyStmt = db.prepare(`
    INSERT INTO price_history (product_id, day, old_price, new_price)
    SELECT ?1, date('now'), ?2, ?3
    WHERE NOT EXISTS (
      SELECT 1 FROM (SELECT old_price, new_price FROM price_history WHERE product_id = ?1 ORDER BY day DESC LIMIT 1)
      WHERE old_price = ?2 AND new_price = ?3
    )
    ON CONFLICT(product_id, day) DO UPDATE SET old_price = excluded.old_price, new_price = excluded.new_price
  `);

  let inserted = 0;
  let updated = 0;

  db.exec('BEGIN;');
  try {
    const deletedDemo = db
      .prepare('DELETE FROM products WHERE store_id = ? AND is_demo = 1')
      .run(store.id).changes;

    for (const item of items) {
      const name = decodeBasicHtml(item.name);
      const subcategory = normalizeSubcategory(store.category, decodeBasicHtml(item.subcategory), name);
      const existing = findStmt.get(store.id, item.external_id);
      if (existing) {
        updateStmt.run(
          name,
          subcategory,
          item.gender,
          item.image_url,
          item.old_price,
          item.new_price,
          item.discount_percent,
          item.product_url,
          existing.id,
        );
        historyStmt.run(existing.id, item.old_price, item.new_price);
        updated++;
      } else {
        const { lastInsertRowid } = insertStmt.run(
          store.id,
          item.external_id,
          name,
          subcategory,
          item.gender,
          item.image_url,
          item.old_price,
          item.new_price,
          item.discount_percent,
          item.product_url,
          store.synced_at ? 1 : 0, // la primul sync al magazinului nu marcam totul ca nou
        );
        historyStmt.run(lastInsertRowid, item.old_price, item.new_price);
        inserted++;
      }
    }

    let expired = 0;
    const activeIds = items.map((i) => i.external_id).filter(Boolean);
    if (activeIds.length > 0) {
      const placeholders = activeIds.map(() => '?').join(', ');
      expired = db
        .prepare(
          `UPDATE products SET expired_at = datetime('now') WHERE store_id = ? AND is_demo = 0 AND expired_at IS NULL AND external_id NOT IN (${placeholders})`,
        )
        .run(store.id, ...activeIds).changes;
    }
    db.exec('COMMIT;');
    console.log(
      `[OK] ${store.name}: ${inserted} adaugate, ${updated} actualizate, ${deletedDemo} demo sterse, ${expired} expirate.`,
    );
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}


const BERSHKA_BASE = 'https://www.bershka.com/itxrest/3/catalog/store/45109523/40259547';
const BERSHKA_COMMON = 'appId=2&languageId=-21&locale=ro_RO';
const BERSHKA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Referer: 'https://www.bershka.com/ro/',
};

const BERSHKA_FEEDS = [
  { categoryId: '1010419519', defaultGender: 'femei' },
  { categoryId: '1010753412', defaultGender: 'barbati' },
];

function normalizeBershkaTitle(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (clean === clean.toUpperCase()) {
    return toReadableTitle(clean);
  }
  return clean;
}

function mapBershkaGender(sectionNameEN, fallback) {
  const s = String(sectionNameEN || '').toUpperCase();
  if (s === 'WOMEN' || s === 'WOMAN') return 'femei';
  if (s === 'MEN' || s === 'MAN') return 'barbati';
  if (s === 'UNISEX') return 'unisex';
  return fallback || 'unisex';
}

function extractBershkaProductUrl(p, bp) {
  const raw = String(p?.productUrl || bp?.productUrl || '').trim().replace(/^\/+/, '');
  if (!raw) return 'https://www.bershka.com/ro/';
  if (/^https?:\/\//.test(raw)) return raw;
  return `https://www.bershka.com/ro/${raw.endsWith('.html') ? raw : `${raw}.html`}`;
}

function extractBershkaOffer(p, bp) {
  const colors = Array.isArray(bp?.detail?.colors) ? bp.detail.colors : [];
  if (colors.length === 0) return null;

  const mainColor = colors.find((c) => String(c?.id) === String(p?.mainColorid));
  const orderedColors = mainColor
    ? [mainColor, ...colors.filter((c) => c !== mainColor)]
    : colors;

  for (const color of orderedColors) {
    const sizes = Array.isArray(color?.sizes) ? color.sizes : [];
    const orderedSizes = [
      ...sizes.filter((s) => s?.isBuyable),
      ...sizes.filter((s) => !s?.isBuyable),
    ];

    for (const s of orderedSizes) {
      const newPriceRaw = Number(s?.price);
      const oldPriceRaw = Number(s?.oldPrice);
      if (!Number.isFinite(newPriceRaw) || !Number.isFinite(oldPriceRaw)) continue;
      if (newPriceRaw <= 0 || oldPriceRaw <= newPriceRaw) continue;

      const newPrice = Number((newPriceRaw / 100).toFixed(2));
      const oldPrice = Number((oldPriceRaw / 100).toFixed(2));
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
      );
      if (discountPercent <= 0) continue;

      return {
        colorId: color.id,
        oldPrice,
        newPrice,
        discountPercent,
      };
    }
  }
  return null;
}

function extractBershkaImage(bp, colorId) {
  const xmediaList = Array.isArray(bp?.detail?.xmedia) ? bp.detail.xmedia : [];
  if (xmediaList.length === 0) return null;

  const preferred = xmediaList.find((x) => String(x?.colorCode) === String(colorId));
  const ordered = preferred
    ? [preferred, ...xmediaList.filter((x) => x !== preferred)]
    : xmediaList;

  const PREFERRED_ORIG = ['b1', 'p1', 'a1t', 'a4o', 'a5o', 'a2d', 'a3o', 's1'];

  for (const x of ordered) {
    const candidates = [];
    for (const item of x?.xmediaItems || []) {
      const medias = Array.isArray(item?.medias) && item.medias.length > 0 ? item.medias : [item];
      for (const m of medias) {
        const url = m?.extraInfo?.deliveryUrl;
        if (
          typeof url !== 'string' ||
          !/^https?:\/\//.test(url) ||
          (m.format !== 1 && m.format != null) ||
          !/\.(jpe?g|png|webp)(\?|$)/i.test(url)
        ) {
          continue;
        }
        candidates.push({
          url,
          set: Number(item?.set ?? 99),
          clazz: Number(m?.clazz ?? 99),
          orig: String(m?.extraInfo?.originalName || '').toLowerCase(),
        });
      }
    }

    if (candidates.length === 0) continue;

    const mainPhotos = candidates.filter(
      (c) => c.clazz === 1 && c.orig !== 'r1' && !/-r\.(jpe?g|png|webp)(\?|$)/i.test(c.url),
    );
    const nonSwatch = candidates.filter(
      (c) => c.orig !== 'r1' && !/-r\.(jpe?g|png|webp)(\?|$)/i.test(c.url),
    );
    const pool = mainPhotos.length > 0 ? mainPhotos : nonSwatch.length > 0 ? nonSwatch : candidates;

    pool.sort((a, b) => {
      const setDiff = (a.set === 0 ? 0 : 1) - (b.set === 0 ? 0 : 1);
      if (setDiff !== 0) return setDiff;
      const ai = PREFERRED_ORIG.indexOf(a.orig);
      const bi = PREFERRED_ORIG.indexOf(b.orig);
      const rankA = ai === -1 ? PREFERRED_ORIG.length : ai;
      const rankB = bi === -1 ? PREFERRED_ORIG.length : bi;
      return rankA - rankB;
    });

    return pool[0].url;
  }

  return null;
}

async function fetchBershkaProducts() {
  const items = [];
  const seen = new Set();
  const batchSize = 10;

  for (const feed of BERSHKA_FEEDS) {
    const listUrl = `${BERSHKA_BASE}/category/${feed.categoryId}/product?showProducts=false&${BERSHKA_COMMON}`;
    const listRes = await fetch(listUrl, { headers: BERSHKA_HEADERS });
    if (!listRes.ok) {
      throw new Error(`Bershka category ${feed.categoryId} a raspuns cu status ${listRes.status}`);
    }

    const listData = await listRes.json();
    const productIds = Array.isArray(listData.productIds) ? listData.productIds : [];

    for (let i = 0; i < productIds.length; i += batchSize) {
      const batch = productIds.slice(i, i + batchSize);
      const batchUrl = `${BERSHKA_BASE}/productsArray?categoryId=${feed.categoryId}&productIds=${batch.join('%2C')}&${BERSHKA_COMMON}`;
      const batchRes = await fetch(batchUrl, { headers: BERSHKA_HEADERS });
      if (!batchRes.ok) {
        throw new Error(`Bershka productsArray (${feed.categoryId}) a raspuns cu status ${batchRes.status}`);
      }

      const batchData = await batchRes.json();
      for (const p of batchData.products || []) {
        if (!p || !p.id || !p.name) continue;
        const externalId = `bershka-${p.id}`;
        if (seen.has(externalId)) continue;

        const bp = p.bundleProductSummaries?.[0];
        if (!bp) continue;

        const offer = extractBershkaOffer(p, bp);
        if (!offer) continue;

        seen.add(externalId);
        items.push({
          external_id: externalId,
          name: normalizeBershkaTitle(p.name),
          subcategory: p.familyName ? normalizeBershkaTitle(p.familyName) : 'Altele',
          gender: mapBershkaGender(p.sectionNameEN, feed.defaultGender),
          image_url: extractBershkaImage(bp, offer.colorId),
          old_price: offer.oldPrice,
          new_price: offer.newPrice,
          discount_percent: offer.discountPercent,
          product_url: extractBershkaProductUrl(p, bp),
          _colorName: (p.bundleColors || []).find((c) => String(c?.id) === String(offer.colorId))?.name || '',
        });
      }
    }
  }

  const urlCounts = new Map();
  for (const item of items) {
    urlCounts.set(item.product_url, (urlCounts.get(item.product_url) || 0) + 1);
  }
  for (const item of items) {
    if (urlCounts.get(item.product_url) > 1 && item._colorName) {
      item.name = item.name + ' (' + item._colorName + ')';
    }
    delete item._colorName;
  }

  return items;
}


const PB_BASE = 'https://www.pullandbear.com/itxrest/3/catalog/store/25009523/20309459';
const PB_COMMON = 'languageId=-21&appId=2';
const PB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Referer: 'https://www.pullandbear.com/ro/',
};

const PB_FEEDS = [
  { categoryId: '1010131045', defaultGender: 'femei' },
  { categoryId: '1010131046', defaultGender: 'barbati' },
];

const PB_FAMILY_MAP = {
  TROUSERS: 'Pantaloni',
  JEANS: 'Blugi',
  PLUSH: 'Hanorace',
  SWEATSHIRTS: 'Hanorace',
  'T-SHIRTS': 'Tricouri',
  SHIRTS: 'Cămăși',
  POLOS: 'Tricouri polo',
  JACKETS: 'Geci',
  OUTERWEAR: 'Geci',
  COATS: 'Paltoane',
  BLAZERS: 'Sacouri',
  KNITWEAR: 'Tricotaje',
  SWEATERS: 'Pulovere',
  CARDIGANS: 'Cardigane',
  DRESSES: 'Rochii',
  SKIRTS: 'Fuste',
  SHORTS: 'Pantaloni scurți',
  'BERMUDA SHORTS': 'Pantaloni scurți',
  TOPS: 'Topuri',
  BODYSUITS: 'Body-uri',
  JUMPSUITS: 'Salopete',
  SHOES: 'Încălțăminte',
  FOOTWEAR: 'Încălțăminte',
  BAGS: 'Genți',
  ACCESSORIES: 'Accesorii',
  SWIMWEAR: 'Costume de baie',
  UNDERWEAR: 'Lenjerie',
  PYJAMAS: 'Pijamale',
  'SMALL LEATHER GOODS': 'Accesorii',
  CIRCULAR: 'Altele',
};

function normalizePbTitle(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (clean === clean.toUpperCase()) {
    return toReadableTitle(clean);
  }
  return clean;
}

function mapPbSubcategory(familyName) {
  const key = String(familyName || '').trim().toUpperCase();
  if (!key) return 'Altele';
  return PB_FAMILY_MAP[key] || normalizePbTitle(familyName);
}

function mapPbGender(sectionNameEN, fallback) {
  const s = String(sectionNameEN || '').toUpperCase();
  if (s === 'WOMEN' || s === 'WOMAN') return 'femei';
  if (s === 'MEN' || s === 'MAN') return 'barbati';
  if (s === 'UNISEX') return 'unisex';
  return fallback || 'unisex';
}

function extractPbProductUrl(p, bp, colorId) {
  const raw = String(p?.productUrl || bp?.productUrl || '').trim().replace(/^\/+/, '');
  if (!raw) return 'https://www.pullandbear.com/ro/';

  const baseRaw = raw.split('?')[0].replace(/\.html$/i, '');
  const base = /^https?:\/\//.test(baseRaw)
    ? baseRaw
    : 'https://www.pullandbear.com/ro/' + baseRaw;

  const params = new URLSearchParams();
  const cs = colorId || p?.mainColorid;
  if (cs) params.set('cS', String(cs));
  const pelement = p?.productUrlParam || p?.id;
  if (pelement) params.set('pelement', String(pelement));

  const qs = params.toString();
  return qs ? base + '?' + qs : base;
}

function extractPbOffer(p, bp) {
  const colors = Array.isArray(bp?.detail?.colors) ? bp.detail.colors : [];
  if (colors.length === 0) return null;

  const mainColor = colors.find((c) => String(c?.id) === String(p?.mainColorid));
  const orderedColors = mainColor
    ? [mainColor, ...colors.filter((c) => c !== mainColor)]
    : colors;

  for (const color of orderedColors) {
    const sizes = Array.isArray(color?.sizes) ? color.sizes : [];
    const orderedSizes = [
      ...sizes.filter((s) => s?.isBuyable),
      ...sizes.filter((s) => !s?.isBuyable),
    ];

    for (const s of orderedSizes) {
      const newPriceRaw = Number(s?.price);
      const oldPriceRaw = Number(s?.oldPrice);
      if (!Number.isFinite(newPriceRaw) || !Number.isFinite(oldPriceRaw)) continue;
      if (newPriceRaw <= 0 || oldPriceRaw <= newPriceRaw) continue;

      const newPrice = Number((newPriceRaw / 100).toFixed(2));
      const oldPrice = Number((oldPriceRaw / 100).toFixed(2));
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
      );
      if (discountPercent <= 0) continue;

      return {
        colorId: color.id,
        oldPrice,
        newPrice,
        discountPercent,
      };
    }
  }
  return null;
}

function extractPbImage(bp, colorId) {
  const xmediaList = Array.isArray(bp?.detail?.xmedia) ? bp.detail.xmedia : [];
  if (xmediaList.length === 0) return null;

  const preferred = xmediaList.find((x) => String(x?.colorCode) === String(colorId));
  const ordered = preferred
    ? [preferred, ...xmediaList.filter((x) => x !== preferred)]
    : xmediaList;

  const PREFERRED_ORIG = ['a6m', 'a8m', 'a1m', 'a2m', 'b1', 'p1', 'c1', 'a20m', 'z1', 'k1', 's1'];

  for (const x of ordered) {
    const candidates = [];
    for (const item of x?.xmediaItems || []) {
      const medias = Array.isArray(item?.medias) && item.medias.length > 0 ? item.medias : [item];
      for (const m of medias) {
        const url = m?.extraInfo?.deliveryUrl || m?.url;
        if (
          typeof url !== 'string' ||
          !/^https?:\/\//.test(url) ||
          (m.format !== 1 && m.format != null) ||
          !/\.(jpe?g|png|webp)(\?|$)/i.test(url)
        ) {
          continue;
        }
        candidates.push({
          url,
          set: Number(item?.set ?? 99),
          clazz: Number(m?.clazz ?? 99),
          orig: String(m?.extraInfo?.originalName || '').toLowerCase(),
        });
      }
    }

    if (candidates.length === 0) continue;

    const isSwatch = (c) =>
      c.orig === 'r1' || /-r\.(jpe?g|png|webp)(\?|$)/i.test(c.url) || /\/COLOR_/i.test(c.url);
    const mainPhotos = candidates.filter((c) => c.clazz === 1 && !isSwatch(c));
    const nonSwatch = candidates.filter((c) => !isSwatch(c));
    const pool = mainPhotos.length > 0 ? mainPhotos : nonSwatch.length > 0 ? nonSwatch : candidates;

    pool.sort((a, b) => {
      const setDiff = (a.set === 0 ? 0 : 1) - (b.set === 0 ? 0 : 1);
      if (setDiff !== 0) return setDiff;
      const ai = PREFERRED_ORIG.indexOf(a.orig);
      const bi = PREFERRED_ORIG.indexOf(b.orig);
      const rankA = ai === -1 ? PREFERRED_ORIG.length : ai;
      const rankB = bi === -1 ? PREFERRED_ORIG.length : bi;
      return rankA - rankB;
    });

    return pool[0].url;
  }

  return null;
}

async function fetchPullAndBearProducts() {
  const items = [];
  const seen = new Set();
  const batchSize = 10;

  for (const feed of PB_FEEDS) {
    const listUrl = `${PB_BASE}/category/${feed.categoryId}/product?showProducts=false&${PB_COMMON}`;
    const listRes = await fetch(listUrl, { headers: PB_HEADERS });
    if (!listRes.ok) {
      throw new Error(`Pull&Bear category ${feed.categoryId} a raspuns cu status ${listRes.status}`);
    }

    const listData = await listRes.json();
    const productIds = Array.isArray(listData.productIds) ? listData.productIds : [];

    for (let i = 0; i < productIds.length; i += batchSize) {
      const batch = productIds.slice(i, i + batchSize);
      const batchUrl = `${PB_BASE}/productsArray?${PB_COMMON}&productIds=${batch.join('%2C')}&categoryId=${feed.categoryId}`;
      const batchRes = await fetch(batchUrl, { headers: PB_HEADERS });
      if (!batchRes.ok) {
        throw new Error(`Pull&Bear productsArray (${feed.categoryId}) a raspuns cu status ${batchRes.status}`);
      }

      const batchData = await batchRes.json();
      for (const p of batchData.products || []) {
        if (!p || !p.id || !p.name) continue;
        const externalId = `pullandbear-${p.id}`;
        if (seen.has(externalId)) continue;

        const bp = p.bundleProductSummaries?.[0] || p;
        const offer = extractPbOffer(p, bp);
        if (!offer) continue;

        seen.add(externalId);
        items.push({
          external_id: externalId,
          name: normalizePbTitle(p.name),
          subcategory: mapPbSubcategory(p.familyName),
          gender: mapPbGender(p.sectionNameEN, feed.defaultGender),
          image_url: extractPbImage(bp, offer.colorId),
          old_price: offer.oldPrice,
          new_price: offer.newPrice,
          discount_percent: offer.discountPercent,
          product_url: extractPbProductUrl(p, bp, offer.colorId),
          _colorName: (p.bundleColors || []).find((c) => String(c?.id) === String(offer.colorId))?.name || '',
        });
      }
    }
  }

  const urlCounts = new Map();
  for (const item of items) {
    const baseUrl = String(item.product_url || '').split('?')[0];
    urlCounts.set(baseUrl, (urlCounts.get(baseUrl) || 0) + 1);
  }
  for (const item of items) {
    const baseUrl = String(item.product_url || '').split('?')[0];
    if (urlCounts.get(baseUrl) > 1 && item._colorName) {
      item.name = item.name + ' (' + item._colorName + ')';
    }
    delete item._colorName;
  }

  return items;
}


const HM_PAGE_SIZE = 72;
const HM_MAX_PER_GENDER = 120;
const HM_MAX_PAGES = 3;
const HM_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Origin: 'https://www2.hm.com',
  Referer: 'https://www2.hm.com/',
};

const HM_FEEDS = [
  { pageId: '/ladies/sale/view-all', categoryId: 'ladies_all', gender: 'femei' },
  { pageId: '/men/sale/view-all', categoryId: 'men_all', gender: 'barbati' },
];

const HM_COSMETIC_CAT_RE = /(^|_)(beauty|makeup|skincare|fragrance|perfume|cosmetic|nailpolish|nails|haircare|bodycare|bathbody|brushes)(_|$)/i;

function isHmCosmetic(p) {
  const cat = String(p?.mainCatCode || '');
  const brand = String(p?.brandName || '');
  return HM_COSMETIC_CAT_RE.test(cat) || /h&m\s*beauty/i.test(brand);
}

function guessHmSubcategoryFromName(name) {
  const n = String(name || '').toLowerCase();
  if (/șoset|soset/.test(n)) return 'Șosete';
  if (/chiloț|chilot|sutien|\bbody\b|lenjer/.test(n)) return 'Lenjerie';
  if (/pijam|halat/.test(n)) return 'Pijamale';
  if (/rochi/.test(n)) return 'Rochii';
  if (/fust/.test(n)) return 'Fuste';
  if (/salopet/.test(n)) return 'Salopete';
  if (/palton|trenc|pardesi|mantou|hain[ăa]/.test(n)) return 'Paltoane';
  if (/geac|jachet|parka|hanorac de ploaie/.test(n)) return 'Geci';
  if (/sacou|blazer|vest/.test(n)) return 'Sacouri & Veste';
  if (/cardigan/.test(n)) return 'Cardigane';
  if (/pulover|helianc/.test(n)) return 'Pulovere';
  if (/hanorac/.test(n)) return 'Hanorace';
  if (/căm[aă]ș|camas/.test(n)) return 'Cămăși';
  if (/bluz|malet/.test(n)) return 'Bluze';
  if (/tricou/.test(n)) return 'Tricouri';
  if (/maiou|top\b/.test(n)) return 'Topuri';
  if (/blug|jean[sș]/.test(n)) return 'Blugi';
  if (/colanț|colant|dres/.test(n)) return 'Colanți & Dresuri';
  if (/pantaloni scurt|bermud/.test(n)) return 'Pantaloni scurți';
  if (/pantalon/.test(n)) return 'Pantaloni';
  if (/ghet|cizm|botin|bocanc/.test(n)) return 'Ghete';
  if (/adidaș|adidas|sneaker|pantofi sport/.test(n)) return 'Adidași';
  if (/papuc|sabo[tț]/.test(n)) return 'Papuci';
  if (/pantof|sandal|balerin|mocasin/.test(n)) return 'Încălțăminte';
  if (/geant|poșet|poset|rucsac/.test(n)) return 'Genți';
  if (/căciul|caciul|șapc|sapc|pălăr|palar|beret|bonet|tichi/.test(n)) return 'Căciuli & Șepci';
  if (/fular|eșarf|esarf/.test(n)) return 'Fulare';
  if (/mănuș|manus/.test(n)) return 'Mănuși';
  if (/cure/.test(n)) return 'Curele';
  return 'Altele';
}

function mapHmSubcategory(mainCatCode, productName) {
  const c = String(mainCatCode || '').toLowerCase();
  if (!c) return guessHmSubcategoryFromName(productName);

  if (c.includes('_shirtjackets')) return 'Cămăși-jachetă';
  if (c.includes('_poloshirts')) return 'Tricouri polo';
  if (c.includes('_belts')) return 'Curele';
  if (c.includes('_gloves')) return 'Mănuși';
  if (c.includes('_scarves')) return 'Fulare';
  if (c.includes('_hatscaps') || c.includes('_hats')) return 'Căciuli & Șepci';
  if (c.includes('_bags')) return 'Genți';
  if (c.includes('_jewellery')) return 'Bijuterii';
  if (c.includes('_accessories')) return 'Accesorii';

  if (c.endsWith('_cardigans') || c.includes('_cardigans_')) return 'Cardigane';
  if (c.includes('_jumpers') || c.includes('_halfzip') || c.includes('_cardigansjumpers')) return 'Pulovere';
  if (c.includes('_hoodiessweatshirts')) return 'Hanorace';

  if (c.includes('_blazerssuits_blazers')) return 'Sacouri';
  if (c.includes('_blazerswaistcoats')) return 'Sacouri & Veste';
  if (c.includes('_blazerssuits')) return 'Costume & Sacouri';

  if (c.includes('_coats')) return 'Paltoane';
  if (c.includes('_jacketscoats')) return 'Geci';

  if (c.includes('_jeans')) return 'Blugi';
  if (c.includes('_shorts')) return 'Pantaloni scurți';
  if (c.includes('_trousers')) return 'Pantaloni';
  if (c.includes('_dresses')) return 'Rochii';
  if (c.includes('_skirts')) return 'Fuste';
  if (c.includes('_jumpsuits')) return 'Salopete';

  if (c.includes('_blouses')) return 'Bluze';
  if (c.includes('_shirt_') || c.includes('_shirts_') || c.endsWith('_shirts')) return 'Cămăși';
  if (c.includes('_tshirtstanks')) return 'Tricouri';
  if (c.includes('_tops')) return 'Topuri';

  if (c.includes('_boots') || c.includes('_ankle')) return 'Ghete';
  if (c.includes('_heels')) return 'Pantofi cu toc';
  if (c.includes('_sneakers') || c.includes('_trainers')) return 'Adidași';
  if (c.includes('_slippers')) return 'Papuci';
  if (c.includes('_shoes')) return 'Încălțăminte';

  if (c.includes('_socks')) return 'Șosete';
  if (c.includes('_tightleggings') || c.includes('_sockstights')) return 'Colanți & Dresuri';
  if (c.includes('_lingerie') || c.includes('_underwear')) return 'Lenjerie';
  if (c.includes('_nightwear')) return 'Pijamale';
  if (c.includes('_swimwear')) return 'Costume de baie';
  if (c.includes('_sport')) return 'Sport';

  return guessHmSubcategoryFromName(productName);
}

function normalizeHmUrl(rawUrl, fallback) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return fallback;
  if (clean.startsWith('//')) return 'https:' + clean;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return 'https://www2.hm.com' + clean;
  return fallback;
}

function extractHmOffer(p) {
  const prices = Array.isArray(p?.prices) ? p.prices : [];
  const red = prices.find((x) => x?.priceType === 'redPrice');
  const white = prices.find((x) => x?.priceType === 'whitePrice');

  const newPriceRaw = Number(red?.price);
  if (!Number.isFinite(newPriceRaw) || newPriceRaw <= 0) return null;

  const priorRaw = Number(p?.priorPrice);
  const whiteRaw = Number(white?.price);

  let oldPriceRaw = null;
  if (Number.isFinite(priorRaw) && priorRaw > newPriceRaw) {
    oldPriceRaw = priorRaw;
  } else if (Number.isFinite(whiteRaw) && whiteRaw > newPriceRaw) {
    oldPriceRaw = whiteRaw;
  }
  if (!oldPriceRaw) return null;

  const newPrice = Number(newPriceRaw.toFixed(2));
  const oldPrice = Number(oldPriceRaw.toFixed(2));
  const discountPercent = Math.min(
    100,
    Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
  );
  if (discountPercent <= 0) return null;

  return { oldPrice, newPrice, discountPercent };
}

function extractHmImage(p) {
  const raw =
    p?.modelImage ||
    p?.productImage ||
    (Array.isArray(p?.images) && p.images[0]?.url) ||
    '';
  const url = normalizeHmUrl(raw, null);
  return url && /^https?:\/\//i.test(url) ? url : null;
}

async function fetchHmProducts() {
  const items = [];
  const seen = new Set();

  for (const feed of HM_FEEDS) {
    let genderCount = 0;

    for (let page = 1; page <= HM_MAX_PAGES && genderCount < HM_MAX_PER_GENDER; page++) {
      const apiUrl =
        'https://api.hm.com/search-services/v1/ro_ro/listing/resultpage' +
        '?pageSource=PLP' +
        '&page=' + page +
        '&pageId=' + feed.pageId +
        '&page-size=' + HM_PAGE_SIZE +
        '&categoryId=' + feed.categoryId +
        '&filters=sale:true' +
        '&touchPoint=MOBILE' +
        '&skipStockCheck=false';

      const res = await fetch(apiUrl, { headers: HM_HEADERS });
      if (!res.ok) {
        throw new Error('H&M ' + feed.categoryId + ' (pagina ' + page + ') a raspuns cu status ' + res.status);
      }

      const data = await res.json();
      const products = Array.isArray(data?.plpList?.productList) ? data.plpList.productList : [];
      if (products.length === 0) break;

      for (const p of products) {
        if (genderCount >= HM_MAX_PER_GENDER) break;
        if (!p || !p.id || !p.productName) continue;
        if (p.removed || p.availability?.comingSoon) continue;
        if (p.availability?.stockState && p.availability.stockState !== 'Available') continue;
        if (isHmCosmetic(p)) continue;

        const externalId = 'hm-' + p.id;
        if (seen.has(externalId)) continue;

        const offer = extractHmOffer(p);
        if (!offer) continue;

        const imageUrl = extractHmImage(p);
        if (!imageUrl) continue;

        seen.add(externalId);
        genderCount++;

        items.push({
          external_id: externalId,
          name: String(p.productName).trim(),
          subcategory: mapHmSubcategory(p.mainCatCode, p.productName),
          gender: feed.gender,
          image_url: imageUrl,
          old_price: offer.oldPrice,
          new_price: offer.newPrice,
          discount_percent: offer.discountPercent,
          product_url: normalizeHmUrl(p.url, 'https://www2.hm.com/ro_ro/index.html'),
          _colorName: String(p.colorName || '').trim(),
        });
      }

      const totalPages = Number(data?.pagination?.totalPages || 1);
      if (page >= totalPages) break;
    }
  }

  const nameCounts = new Map();
  for (const item of items) {
    const key = item.name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  for (const item of items) {
    const key = item.name.toLowerCase();
    if (
      nameCounts.get(key) > 1 &&
      item._colorName &&
      !key.includes(item._colorName.toLowerCase())
    ) {
      item.name = item.name + ' (' + item._colorName + ')';
    }
    delete item._colorName;
  }

  return items;
}


const NIKE_MAX_PER_GENDER = 120;
const NIKE_BATCH_SIZE = 100;
const NIKE_MAX_REQUESTS = 4;
const NIKE_HTML_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-GB,en;q=0.9,ro;q=0.8',
};
const NIKE_API_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-GB,en;q=0.9,ro;q=0.8',
  Origin: 'https://www.nike.com',
  Referer: 'https://www.nike.com/',
  'nike-api-caller-id': 'nike:dotcom:browse:wall:client:2.0',
};

const NIKE_FEEDS = [
  { url: 'https://www.nike.com/ro/w/womens-sale-3yaepz5e1x6', defaultGender: 'femei' },
  { url: 'https://www.nike.com/ro/w/mens-sale-3yaepznik1', defaultGender: 'barbati' },
];

const NIKE_KIDS_RE =
  /\b(kids?|older kids?|younger kids?|big kids?|little kids?|baby|toddler|infant|boys?|girls?|youth|pre-?school|grade school|junior|gs|ps|td)\b/i;

function isNikeKids(p) {
  const sub = String(p?.copy?.subTitle || '');
  const title = String(p?.copy?.title || '');
  return NIKE_KIDS_RE.test(sub) || /\b(big kids?|little kids?|older kids?|younger kids?|baby\/toddler|toddlers?)\b/i.test(title);
}

function mapNikeGender(subTitle, fallback) {
  const s = String(subTitle || '');
  if (/\b(women'?s?|woman|female|maternity)\b/i.test(s)) return 'femei';
  if (/\b(men'?s?|man|male)\b/i.test(s)) return 'barbati';
  if (/\bunisex\b/i.test(s)) return 'unisex';
  return fallback || 'unisex';
}

function mapNikeSubcategory(productType, subTitle) {
  const t = String(productType || '').toUpperCase();
  const s = String(subTitle || '').toLowerCase();

  if (t === 'FOOTWEAR') {
    if (/\b(slide|slipper|mule|flip-?flop)s?\b/.test(s)) return 'Papuci';
    if (/\bsandals?\b/.test(s)) return 'Sandale';
    if (/\bboots?\b/.test(s)) return 'Ghete';
    return 'Adidași';
  }

  if (/\b(backpack|duffel|duffle|bag|tote|crossbody|waistpack|hip pack|gym ?sack|sackpack|pouch)\b/.test(s)) {
    return 'Genți & Rucsaci';
  }
  if (/\bsocks?\b/.test(s)) return 'Șosete';
  if (/\b(cap|hat|beanie|bucket|visor|balaclava)\b/.test(s)) return 'Căciuli & Șepci';
  if (/\bgloves?\b/.test(s)) return 'Mănuși';
  if (/\b(scarf|scarves|neck warmer|snood)\b/.test(s)) return 'Fulare';
  if (/\bbelts?\b/.test(s)) return 'Curele';

  if (t === 'EQUIPMENT') {
    return 'Accesorii sport';
  }

  if (/\btracksuits?\b/.test(s)) return 'Treninguri';
  if (/\b(hoodie|sweatshirt|pullover|crewneck|quarter-?zip|half-?zip|fleece)\b/.test(s)) return 'Hanorace';
  if (/\b(jacket|vest|gilet|windrunner|anorak|coat|parka|puffer|bomber|shell)\b/.test(s)) return 'Geci';
  if (/\bpolo\b/.test(s)) return 'Tricouri polo';
  if (/\b(t-?shirt|tee|jersey)\b/.test(s)) return 'Tricouri';
  if (/\b(tank|singlet)\b/.test(s)) return 'Maiouri';
  if (/\b(sports bra|bra)\b/.test(s)) return 'Bustiere sport';
  if (/\b(tight|legging)s?\b/.test(s)) return 'Colanți & Dresuri';
  if (/\b(dress|dresses)\b/.test(s)) return 'Rochii';
  if (/\b(skirt|skort)s?\b/.test(s)) return 'Fuste';
  if (/\b(bodysuit|jumpsuit|romper)s?\b/.test(s)) return 'Salopete & Body-uri';
  if (/\bswim/.test(s)) return 'Costume de baie';
  if (/\b(brief|boxer|underwear|trunk)s?\b/.test(s)) return 'Lenjerie';
  if (/\bshorts\b/.test(s)) return 'Pantaloni scurți';
  if (/\b(trouser|pant|jogger|sweatpant|chino)s?\b/.test(s)) return 'Pantaloni';
  if (/\b(sweater|jumper|knit|cardigan)s?\b/.test(s)) return 'Pulovere';
  if (/\bshirts?\b/.test(s)) return 'Cămăși';
  if (/\btops?\b/.test(s)) return 'Topuri';

  if (/\b(slide|slipper|mule|flip-?flop)s?\b/.test(s)) return 'Papuci';
  if (/\bsandals?\b/.test(s)) return 'Sandale';
  if (/\bboots?\b/.test(s)) return 'Ghete';
  if (/\b(shoe|sneaker|trainer|runner)s?\b/.test(s)) return 'Adidași';

  return 'Altele';
}

function extractNikeOffer(p) {
  const newPriceRaw = Number(p?.prices?.currentPrice);
  const oldPriceRaw = Number(p?.prices?.initialPrice);
  if (!Number.isFinite(newPriceRaw) || !Number.isFinite(oldPriceRaw)) return null;
  if (newPriceRaw <= 0 || oldPriceRaw <= newPriceRaw) return null;

  const newPrice = Number(newPriceRaw.toFixed(2));
  const oldPrice = Number(oldPriceRaw.toFixed(2));
  const discountPercent = Math.min(
    100,
    Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
  );
  if (discountPercent <= 0) return null;

  return { oldPrice, newPrice, discountPercent };
}

function extractNikeImage(p) {
  const portrait = p?.colorwayImages?.portraitURL;
  const squarish = p?.colorwayImages?.squarishURL;
  const isApparel = String(p?.productType || '').toUpperCase() === 'APPAREL';
  const raw = isApparel ? portrait || squarish : squarish || portrait;
  const url = String(raw || '').trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

function extractNikeProductUrl(p) {
  const abs = String(p?.pdpUrl?.url || '').trim();
  if (/^https?:\/\//i.test(abs)) return abs;
  const rel = String(p?.pdpUrl?.path || '').trim();
  if (rel.startsWith('/')) return 'https://www.nike.com' + rel;
  return null;
}

function withNikePagination(nextPath, anchor, count) {
  const u = new URL(nextPath, 'https://api.nike.com');
  if (anchor != null) u.searchParams.set('anchor', String(anchor));
  if (count != null) u.searchParams.set('count', String(count));
  return u.toString();
}

async function fetchNikeProducts() {
  const items = [];
  const seen = new Set();

  for (const feed of NIKE_FEEDS) {
    const htmlRes = await fetch(feed.url, { headers: NIKE_HTML_HEADERS });
    if (!htmlRes.ok) {
      throw new Error('Nike pagina ' + feed.url + ' a raspuns cu status ' + htmlRes.status);
    }
    const html = await htmlRes.text();
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) {
      throw new Error('Nike nu a inclus __NEXT_DATA__ pentru ' + feed.url);
    }

    const wall = JSON.parse(match[1])?.props?.pageProps?.initialState?.Wall;
    const nextPath = wall?.pageData?.next;
    let currentUrl = nextPath ? withNikePagination(nextPath, 0, NIKE_BATCH_SIZE) : null;
    let fallbackGroupings = Array.isArray(wall?.productGroupings) ? wall.productGroupings : [];

    let genderCount = 0;
    let requests = 0;

    while (genderCount < NIKE_MAX_PER_GENDER && requests < NIKE_MAX_REQUESTS) {
      let groupings = [];
      let followingNext = null;

      if (currentUrl) {
        const apiRes = await fetch(currentUrl, { headers: NIKE_API_HEADERS });
        if (!apiRes.ok) {
          throw new Error('Nike API a raspuns cu status ' + apiRes.status + ' pentru ' + feed.defaultGender);
        }
        const data = await apiRes.json();
        groupings = Array.isArray(data?.productGroupings) ? data.productGroupings : [];
        followingNext = data?.pages?.next
          ? withNikePagination(data.pages.next, null, NIKE_BATCH_SIZE)
          : null;
        requests++;
      } else if (requests === 0 && fallbackGroupings.length > 0) {
        groupings = fallbackGroupings;
        requests++;
      } else {
        break;
      }

      if (groupings.length === 0) break;

      for (const g of groupings) {
        if (genderCount >= NIKE_MAX_PER_GENDER) break;
        const variants = Array.isArray(g?.products) ? g.products : [];

        for (const p of variants) {
          if (!p || !p.copy?.title) continue;
          if (isNikeKids(p)) continue;

          const idKey = p.productCode || p.internalPid || p.globalProductId;
          if (!idKey) continue;
          const externalId = 'nike-' + idKey;
          if (seen.has(externalId)) break;

          const offer = extractNikeOffer(p);
          if (!offer) continue;

          const imageUrl = extractNikeImage(p);
          const productUrl = extractNikeProductUrl(p);
          if (!imageUrl || !productUrl) continue;

          seen.add(externalId);
          genderCount++;

          items.push({
            external_id: externalId,
            name: String(p.copy.title).trim(),
            subcategory: mapNikeSubcategory(p.productType, p.copy.subTitle),
            gender: mapNikeGender(p.copy.subTitle, feed.defaultGender),
            image_url: imageUrl,
            old_price: offer.oldPrice,
            new_price: offer.newPrice,
            discount_percent: offer.discountPercent,
            product_url: productUrl,
            _colorName: String(
              p.displayColors?.colorDescription || p.displayColors?.simpleColor?.label || '',
            ).trim(),
          });
          break;
        }
      }

      currentUrl = followingNext;
      if (!currentUrl) break;
    }
  }

  const nameCounts = new Map();
  for (const item of items) {
    const key = item.name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  for (const item of items) {
    const key = item.name.toLowerCase();
    if (
      nameCounts.get(key) > 1 &&
      item._colorName &&
      !key.includes(item._colorName.toLowerCase())
    ) {
      item.name = item.name + ' (' + item._colorName + ')';
    }
    delete item._colorName;
  }

  return items;
}


const ISTYLE_MAX_PRODUCTS = 200;
const ISTYLE_PAGE_LIMIT = 250;
const ISTYLE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Referer: 'https://istyle.ro/collections/promo',
};

const ISTYLE_ACCESSORY_RE =
  /husa|carcasa|bumper|folie|cablu|incarcator|adaptor|priza|curea|snur|breloc|geanta|mousepad|tastatura|mouse\b|pencil|case\b|cover|charger|cable|adapter|accesori/;

function mapIstyleSubcategory(productType, title) {
  // titlul conteaza doar fara product_type: "Husa pentru iPhone" nu este un iPhone
  const s = String(productType || '').trim().toLowerCase() || String(title || '').toLowerCase();

  if (ISTYLE_ACCESSORY_RE.test(s)) return 'Accesorii';
  if (s.includes('iphone')) return 'iPhone';
  if (s.includes('macbook') || s.includes('imac') || s === 'mac' || s.includes('mac mini') || s.includes('mac studio')) return 'Mac';
  if (s.includes('ipad')) return 'iPad';
  if (s.includes('watch')) return 'Apple Watch';
  if (s.includes('airpods') || s.includes('beats')) return 'Audio';
  return String(productType || '').trim() || 'Tehnologie';
}

function pickBestIstyleVariant(variants) {
  if (!Array.isArray(variants) || variants.length === 0) return null;

  const discounted = variants.filter((v) => {
    const price = Number(v?.price);
    const compareAt = Number(v?.compare_at_price);
    return Number.isFinite(price) && Number.isFinite(compareAt) && price > 0 && compareAt > price;
  });

  if (discounted.length === 0) return null;

  discounted.sort((a, b) => {
    if (Boolean(b.available) !== Boolean(a.available)) return b.available ? 1 : -1;
    const discA = (Number(a.compare_at_price) - Number(a.price)) / Number(a.compare_at_price);
    const discB = (Number(b.compare_at_price) - Number(b.price)) / Number(b.compare_at_price);
    return discB - discA;
  });

  return discounted[0];
}

async function fetchIstyleProducts() {
  const items = [];
  const seen = new Set();

  for (let page = 1; page <= 5; page++) {
    if (items.length >= ISTYLE_MAX_PRODUCTS) break;

    const url =
      'https://istyle.ro/collections/promo/products.json?limit=' +
      ISTYLE_PAGE_LIMIT +
      '&page=' +
      page;

    const res = await fetch(url, { headers: ISTYLE_HEADERS });
    if (!res.ok) {
      throw new Error('iSTYLE API a raspuns cu status ' + res.status + ' la pagina ' + page);
    }

    const data = await res.json();
    const products = Array.isArray(data?.products) ? data.products : [];
    if (products.length === 0) break;

    for (const p of products) {
      if (items.length >= ISTYLE_MAX_PRODUCTS) break;
      if (!p?.id || !p?.title || !p?.handle) continue;

      const externalId = 'istyle-' + p.id;
      if (seen.has(externalId)) continue;

      const bestVariant = pickBestIstyleVariant(p.variants);
      if (!bestVariant) continue;

      const newPrice = Number(Number(bestVariant.price).toFixed(2));
      const oldPrice = Number(Number(bestVariant.compare_at_price).toFixed(2));
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
      );
      if (discountPercent <= 0) continue;

      const imgSrc = String(p?.images?.[0]?.src || '').trim();
      if (!/^https?:\/\//i.test(imgSrc)) continue;

      seen.add(externalId);

      const variantTitle =
        bestVariant.title && bestVariant.title !== 'Default Title'
          ? ' (' + bestVariant.title.trim() + ')'
          : '';

      items.push({
        external_id: externalId,
        name: String(p.title).trim() + variantTitle,
        subcategory: mapIstyleSubcategory(p.product_type, p.title),
        gender: null,
        image_url: imgSrc,
        old_price: oldPrice,
        new_price: newPrice,
        discount_percent: discountPercent,
        product_url: 'https://istyle.ro/products/' + p.handle,
      });
    }

    if (products.length < ISTYLE_PAGE_LIMIT) break;
  }

  return items;
}


const ALTEX_MAX_PRODUCTS = 240;
const ALTEX_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
  Origin: 'https://altex.ro',
  Referer: 'https://altex.ro/',
};

const ALTEX_CATEGORY_SLUGS = [
  { slug: 'telefoane-tablete-si-wearables', label: 'Telefoane & Wearables' },
  { slug: 'audio-portabile', label: 'Audio' },
  { slug: 'laptop-desktop-it-birotica', label: 'Laptop & IT' },
  { slug: 'gaming-jocuri', label: 'Gaming' },
  { slug: 'televizoare', label: 'TV & Audio-Video' },
  { slug: 'electrocasnice-mari', label: 'Electrocasnice mari' },
  { slug: 'electrocasnice-mici-vesela', label: 'Electrocasnice mici' },
];

function buildAltexImageUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/')) return 'https://lcdn.altex.ro' + s;
  return 'https://lcdn.altex.ro/' + s;
}

function buildAltexProductUrl(raw, sku) {
  const s = String(raw || '').trim();
  if (/^https?:\/\//i.test(s)) return s;
  const slug = s.replace(/^\/+|\/+$/g, '');
  const code = String(sku || '').trim();
  if (!slug || !code) return null;
  return 'https://altex.ro/' + slug + '/cpd/' + encodeURIComponent(code) + '/';
}

function mapAltexSubcategory(fallbackLabel, name) {
  const n = String(name || '').toLowerCase();
  if (/\b(iphone|samsung galaxy|telefon|smartphone|tableta|ipad|watch|smartwatch|bratara)\b/.test(n)) {
    return 'Telefoane & Wearables';
  }
  if (/\b(laptop|notebook|macbook|pc|desktop|monitor|imprimanta|ssd|tastatura|mouse|router)\b/.test(n)) {
    return 'Laptop & IT';
  }
  if (/\b(casti|airpods|boxa|soundbar|audio)\b/.test(n)) return 'Audio';
  if (/\b(playstation|xbox|nintendo|gaming|console|controller)\b/.test(n)) return 'Gaming';
  if (/\b(tv|televizor|oled|qled|video)\b/.test(n)) return 'TV & Audio-Video';
  if (/\b(frigider|combina frigorifica|masina de spalat|aragaz|cuptor|hota)\b/.test(n)) {
    return 'Electrocasnice mari';
  }
  if (/\b(espressor|cafetiera|blender|mixer|aspirator|fier de calcat|prAjitor|prajitor)\b/.test(n)) {
    return 'Electrocasnice mici';
  }
  return fallbackLabel || 'Tehnologie';
}

async function fetchAltexProducts() {
  const items = [];
  const seen = new Set();

  for (const cat of ALTEX_CATEGORY_SLUGS) {
    if (items.length >= ALTEX_MAX_PRODUCTS) break;

    const url =
      'https://fenrir.altex.ro/promo/campaign/oferte-catalog/' +
      cat.slug +
      '/?include_products=1';

    const res = await fetch(url, { headers: ALTEX_HEADERS });
    if (!res.ok) {
      // oprim tot: cu o categorie lipsa, curatarea ar sterge produse care inca exista
      throw new Error('Altex ' + cat.slug + ' a raspuns cu status ' + res.status);
    }

    const data = await res.json();
    const rawProducts = data?.products;
    const products = Array.isArray(rawProducts)
      ? rawProducts
      : Object.values(rawProducts || {});

    for (const p of products) {
      if (items.length >= ALTEX_MAX_PRODUCTS) break;
      if (!p || !p.name) continue;

      if (p.stock_status !== undefined && Number(p.stock_status) === 0) continue;

      const oldPriceRaw = Number(p.price);
      const newPriceRaw = Number(p.final_price);
      if (!Number.isFinite(oldPriceRaw) || !Number.isFinite(newPriceRaw)) continue;
      if (newPriceRaw <= 0 || oldPriceRaw <= newPriceRaw) continue;

      const idKey = p.sku || p.id || p.url;
      if (!idKey) continue;
      const externalId = 'altex-' + idKey;
      if (seen.has(externalId)) continue;

      const imageUrl = buildAltexImageUrl(p.image);
      const productUrl = buildAltexProductUrl(p.url, p.sku);
      if (!imageUrl || !productUrl) continue;

      const oldPrice = Number(oldPriceRaw.toFixed(2));
      const newPrice = Number(newPriceRaw.toFixed(2));
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
      );
      if (discountPercent <= 0) continue;

      seen.add(externalId);

      items.push({
        external_id: externalId,
        name: String(p.name).trim(),
        subcategory: mapAltexSubcategory(cat.label, p.name),
        gender: null,
        image_url: imageUrl,
        old_price: oldPrice,
        new_price: newPrice,
        discount_percent: discountPercent,
        product_url: productUrl,
      });
    }
  }

  return items;
}


const DOUGLAS_MAX_PRODUCTS = 240;
const DOUGLAS_MAX_PAGES = 54; // toate paginile de reduceri; ne oprim la DOUGLAS_MAX_PRODUCTS
const DOUGLAS_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
};

const DOUGLAS_SALE_URL = 'https://www.douglas.ro/ro/c/reduceri/05';

// Citeste obiectul sau lista JSON care incepe la pozitia start, ignorand ce urmeaza dupa
function extractJson(str, start) {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if ((ch === '}' || ch === ']') && --depth === 0) return JSON.parse(str.slice(start, i + 1));
  }
  throw new Error('JSON incomplet in pagina.');
}

function extractDouglasState(html) {
  const match = html.match(/<script[^>]*id=["']state-body["'][^>]*>([\s\S]*?)<\/script>/i);
  const start = match ? match[1].indexOf('{') : -1;
  return start === -1 ? null : extractJson(match[1], start);
}

function buildDouglasName(p, fallbackSubcat) {
  const brand = String(p?.brand?.name || p?.manufacturer || '').trim();
  const className = String(p?.classifications?.[0]?.name || '').trim();
  const rawName = String(p?.name || '').trim();
  const isGeneric = !rawName || /^\d+\s*(buc|ml|g|kg)$/i.test(rawName);

  const base = isGeneric ? className || fallbackSubcat : rawName;
  if (brand && !base.toLowerCase().includes(brand.toLowerCase())) {
    return brand + ' - ' + base;
  }
  return base;
}

function mapDouglasGender(text, isPerfume) {
  const s = String(text || '').toLowerCase();
  if (/\b(barbati|barbatesti|men|homme|pour homme|masculin)\b/.test(s)) return 'barbati';
  if (/\b(femei|dama|women|femme|pour femme|feminin)\b/.test(s)) return 'femei';
  if (/\b(unisex|shared)\b/.test(s)) return 'unisex';
  return isPerfume ? 'unisex' : 'femei';
}

// originalValue este PRP (pret recomandat de producator), nu un pret practicat: il ignoram.
// Reducere reala = Douglas isi taie propriul pret anterior (lowestValue, minimul pe 30 de zile).
function extractDouglasPrices(p) {
  const newPrice = Number(p?.price?.value);
  const oldPrice = Number(p?.price?.lowestValue);
  if (!(newPrice > 0 && oldPrice > newPrice)) return null;

  const discountPercent = Math.min(100, Math.round(((oldPrice - newPrice) / oldPrice) * 100));
  if (discountPercent < 1) return null;

  return {
    oldPrice: Number(oldPrice.toFixed(2)),
    newPrice: Number(newPrice.toFixed(2)),
    discountPercent,
  };
}

async function fetchDouglasProducts() {
  const items = [];
  const seen = new Set();

  for (let page = 1; page <= DOUGLAS_MAX_PAGES && items.length < DOUGLAS_MAX_PRODUCTS; page++) {
    const u = new URL(DOUGLAS_SALE_URL);
    if (page > 1) u.searchParams.set('page', String(page)); // paginarea Douglas incepe de la 1

    const res = await fetch(u.toString(), { headers: DOUGLAS_HEADERS });
    // o pagina lipsa opreste sync-ul, altfel curatarea ar sterge produse care inca exista
    if (!res.ok) {
      throw new Error('Douglas pagina ' + u.toString() + ' a raspuns cu status ' + res.status);
    }

    const state = extractDouglasState(await res.text());
    const products = state?.search?.result?.products;
    if (!Array.isArray(products) || products.length === 0) break;

    for (const p of products) {
      if (items.length >= DOUGLAS_MAX_PRODUCTS) break;
      if (!p || !p.code) continue;

      if (p.stock?.stockLevelStatus === 'outOfStock') continue;

      const externalId = 'douglas-' + p.code;
      if (seen.has(externalId)) continue;

      const prices = extractDouglasPrices(p);
      if (!prices) continue;

      const imgUrl = String(p?.images?.[0]?.url || '').trim();
      if (!/^https?:\/\//i.test(imgUrl)) continue;

      const relUrl = String(p?.url || '').trim();
      const productUrl = /^https?:\/\//i.test(relUrl)
        ? relUrl
        : relUrl.startsWith('/')
          ? 'https://www.douglas.ro' + relUrl
          : 'https://www.douglas.ro/ro/p/' + (p.baseProduct || p.code);

      seen.add(externalId);

      const subcat = String(p?.classifications?.[0]?.name || 'Cosmetice').trim();
      const combinedText = [p?.name, p?.description, subcat, relUrl].join(' ');

      items.push({
        external_id: externalId,
        name: buildDouglasName(p, subcat),
        subcategory: subcat,
        gender: mapDouglasGender(combinedText, /parfum|toalet/i.test(subcat)),
        image_url: imgUrl,
        old_price: prices.oldPrice,
        new_price: prices.newPrice,
        discount_percent: prices.discountPercent,
        product_url: productUrl,
      });
    }

    const totalPages = state?.search?.result?.pagination?.totalPages;
    if (Number.isFinite(totalPages) && page >= totalPages) break;
  }

  return items;
}


const DM_BASE_URL = 'https://product-search.services.dmtech.com/ro/search/static';
const DM_PAGE_SIZE = 50;
const DM_MAX_PAGES = 10;
const DM_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
};

function parseDmPrice(val) {
  if (!val) return NaN;
  const cleaned = String(val)
    .replace(/\s*(lei|ron)\s*/gi, '')
    .replace(/\./g, '')
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

function normalizeDmText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function mapDmSubcategory(text) {
  const s = normalizeDmText(text);
  if (/\b(ruj|buze|rimel|mascara|creion de ochi|eyeliner|fard|fond de ten|corector|pudra|blush|sprancene|gloss|iluminator|concealer|bronzer|oja|unghii|nyx|maybelline|essence|catrice|bourjois)\b/.test(s)) {
    return 'Machiaj';
  }
  if (/\b(parfum|eau de|apa de toaleta|apa de parfum|body mist|spray de corp)\b/.test(s)) {
    return 'Parfumuri';
  }
  if (/\b(fata|ten|serum|ser |crema de zi|crema de noapte|demachiant|micelar|gel de curatare|exfoliant|masca de fata|spf|retinol|hialuron)\b/.test(s)) {
    return 'Ingrijire fata';
  }
  if (/\b(par|sampon|balsam|masca de par|vopsea|tuns|vopsit|fixativ|spuma de par|ulei de par|perie)\b/.test(s)) {
    return 'Par';
  }
  if (/\b(ulei de baie|gel de dus|crema de corp|lotiune|sapun|deodorant|antiperspirant|corp|maini|picioare|baie|scrub)\b/.test(s)) {
    return 'Ingrijire corp';
  }
  if (/\b(absorbante|tampoane|pasta de dinti|periuta|apa de gura|epilat|lama de ras|igiena|incontinenta)\b/.test(s)) {
    return 'Ingrijire personala';
  }
  if (/\b(bomboane|vitamine|supliment|ceai|chili|bio|proteine|vegan)\b/.test(s)) {
    return 'Sanatate si bio';
  }
  return 'Cosmetice';
}

function mapDmGender(text) {
  const s = normalizeDmText(text);
  if (/\b(men|barbati|barbat|homme|masculin|aftershave|barba)\b/.test(s)) return 'barbati';
  if (/\b(femei|dama|femme|women|feminin|ruj|mascara|rimel|corector|creion de ochi|creion de buze|fond de ten|fard|gloss|blush)\b/.test(s)) {
    return 'femei';
  }
  return 'unisex';
}

async function fetchDmProducts() {
  const items = [];
  const seen = new Set();
  let totalSeen = 0;
  let skippedNoDiscount = 0;

  for (let page = 0; page < DM_MAX_PAGES; page++) {
    const u = new URL(DM_BASE_URL);
    u.searchParams.set('isSellout', 'true');
    u.searchParams.set('pageSize', String(DM_PAGE_SIZE));
    u.searchParams.set('sort', 'price_asc');
    u.searchParams.set('currentPage', String(page));
    u.searchParams.set('searchType', 'editorial-search');
    u.searchParams.set('type', 'search-static');

    const res = await fetch(u.toString(), { headers: DM_HEADERS });
    if (!res.ok) {
      if (page === 0) {
        throw new Error('dm API a raspuns cu status ' + res.status);
      }
      break;
    }

    const data = await res.json();
    const products = Array.isArray(data.products) ? data.products : [];
    if (products.length === 0) break;

    for (const p of products) {
      totalSeen++;
      const tile = p && p.tileData ? p.tileData : {};
      const id = p.dan || tile.dan || p.gtin;
      if (!id) continue;

      const externalId = 'dm-' + id;
      if (seen.has(externalId)) continue;

      const priceBlock = tile.price && tile.price.price ? tile.price.price : {};
      const newPriceRaw = parseDmPrice(priceBlock.current && priceBlock.current.value);
      const oldPriceRaw = parseDmPrice(priceBlock.previous && priceBlock.previous.value);

      if (!Number.isFinite(newPriceRaw)) continue;
      if (!Number.isFinite(oldPriceRaw) || oldPriceRaw <= newPriceRaw) {
        skippedNoDiscount++;
        continue;
      }

      const newPrice = Number(newPriceRaw.toFixed(2));
      const oldPrice = Number(oldPriceRaw.toFixed(2));
      const discountPercent = Math.min(
        100,
        Math.max(0, Math.round(((oldPrice - newPrice) / oldPrice) * 100)),
      );
      if (discountPercent < 1) {
        skippedNoDiscount++;
        continue;
      }

      const imgUrl =
        tile.images && tile.images[0] && tile.images[0].tileSrc
          ? String(tile.images[0].tileSrc).trim()
          : '';
      if (!/^https?:\/\//i.test(imgUrl)) continue;
      // cadru 4:3 ca al cardului (altfel pozele inguste sunt marite si decupate); c_lpad nu mareste produsul
      const imgUrlHiRes = imgUrl.replace('c_fit,h_320,w_320', 'c_lpad,b_white,h_900,w_1200');

      const selfPath = String(tile.self || '').trim();
      const productUrl = /^https?:\/\//i.test(selfPath)
        ? selfPath
        : selfPath.startsWith('/')
          ? 'https://www.dm.ro' + selfPath
          : 'https://www.dm.ro/';

      const brand = String(p.brandName || (tile.brand && tile.brand.name) || '').trim();
      const title = String(p.title || (tile.title && tile.title.tileHeadline) || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!title) continue;

      const name =
        brand && !title.toLowerCase().includes(brand.toLowerCase())
          ? brand + ' - ' + title
          : title;

      seen.add(externalId);
      items.push({
        external_id: externalId,
        name,
        subcategory: mapDmSubcategory(name),
        gender: mapDmGender(name),
        image_url: imgUrlHiRes,
        old_price: oldPrice,
        new_price: newPrice,
        discount_percent: discountPercent,
        product_url: productUrl,
      });
    }

    const totalPages = Number(data.totalPages);
    if (Number.isFinite(totalPages) && page + 1 >= totalPages) break;
  }

  console.log(
    '[dm] Procesate: ' + totalSeen + ', reduse salvabile: ' + items.length + ', fara reducere reala: ' + skippedNoDiscount,
  );
  return items;
}


const TACO_BELL_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
};

function decodeBasicHtml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseFoodPrice(val) {
  const cleaned = String(val || '')
    .replace(/[^0-9.,]/g, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Number(num.toFixed(2)) : NaN;
}

async function fetchTacoBellProducts() {
  const url = 'https://taco-bell.ro/oferte';
  const res = await fetch(url, {
    headers: TACO_BELL_HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error('Taco Bell /oferte a raspuns cu status ' + res.status);
  }
  const html = await res.text();
  const cards = [...html.matchAll(/<div class="card-inner">([\s\S]*?)<\/a>/gi)];
  const items = [];
  const seen = new Set();

  for (const c of cards) {
    const block = c[1];
    const titleRaw = block.match(/class="card-title[^"]*"[^>]*>(?:<span>)?([^<]+)/i)?.[1];
    const priceRaw = block.match(/class="card-price[^"]*"[^>]*>([^<]+)/i)?.[1];
    const hrefRaw = block.match(/href=["']([^"']+)["']/i)?.[1];
    const imgTag = block.match(/<img[^>]*>/i)?.[0] || '';
    const imgRaw = imgTag.match(/\ssrc=["']([^"']+)["']/i)?.[1];

    const name = decodeBasicHtml(titleRaw);
    const price = parseFoodPrice(priceRaw);
    if (!name || !Number.isFinite(price) || !hrefRaw) continue;

    const productUrl = new URL(hrefRaw, url).toString();
    const slug = productUrl
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase();
    const externalId = 'taco-bell-' + slug;
    if (seen.has(externalId)) continue;

    const imgUrl = imgRaw ? new URL(imgRaw, url).toString() : '';
    if (!/^https?:\/\//i.test(imgUrl)) continue;

    seen.add(externalId);
    items.push({
      external_id: externalId,
      name,
      subcategory: 'Oferte',
      gender: null,
      image_url: imgUrl,
      old_price: price,
      new_price: price,
      discount_percent: 0,
      product_url: productUrl,
    });
  }

  return items;
}


function resolveDevalue(arr, idx, depth, seen) {
  if (depth === undefined) depth = 0;
  if (!seen) seen = new Set();
  if (typeof idx !== 'number') return idx;
  if (idx < 0 || idx >= arr.length || depth > 12) return undefined;
  const val = arr[idx];
  if (val === null || typeof val !== 'object') return val;
  if (seen.has(idx)) return null;
  const nextSeen = new Set(seen);
  nextSeen.add(idx);
  if (Array.isArray(val)) {
    return val.map((item) => resolveDevalue(arr, item, depth + 1, nextSeen));
  }
  const obj = {};
  for (const [k, v] of Object.entries(val)) {
    obj[k] = resolveDevalue(arr, v, depth + 1, nextSeen);
  }
  return obj;
}

function extractRichText(blocks) {
  if (!Array.isArray(blocks)) return '';
  const parts = [];
  for (const b of blocks) {
    if (!b || !Array.isArray(b.children)) continue;
    const line = b.children
      .map((ch) => (ch && typeof ch.text === 'string' ? ch.text : ''))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (line) parts.push(line);
  }
  return parts.join(' ').trim();
}

function detectFoodOfferType(title, description) {
  const s = (String(title || '') + ' ' + String(description || ''))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/1\s*\+\s*1|mai primesti unul|doua .* la pretul unuia|al doilea gratuit/.test(s)) {
    return '1+1';
  }
  if (/\b(voucher|cupon|cod promo)\b/.test(s)) return 'Voucher';
  if (/\b(combo|menu|meniu|box|bucket|duet)\b/.test(s)) return 'Combo';
  return 'Promoție';
}

function saveStoreFoodOffers(db, storeSlug, offers) {
  const store = db.prepare('SELECT id, name FROM stores WHERE slug = ?').get(storeSlug);
  if (!store) {
    throw new Error('Magazinul "' + storeSlug + '" nu exista in tabela stores.');
  }
  if (!Array.isArray(offers) || offers.length === 0) {
    throw new Error('Nu am primit nicio oferta pentru ' + store.name + '. Nu modific baza de date.');
  }

  const findByUrl = db.prepare(
    'SELECT id FROM food_offers WHERE store_id = ? AND is_demo = 0 AND offer_url = ?',
  );
  const findByTitle = db.prepare(
    'SELECT id FROM food_offers WHERE store_id = ? AND is_demo = 0 AND title = ?',
  );
  const insertStmt = db.prepare(
    'INSERT INTO food_offers (store_id, title, description, offer_type, price, discount_percent, expires_at, offer_url, old_price, image_url, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
  );
  const updateStmt = db.prepare(
    'UPDATE food_offers SET title = ?, description = ?, offer_type = ?, price = ?, discount_percent = ?, expires_at = ?, offer_url = ?, old_price = ?, image_url = ?, is_demo = 0, expired_at = NULL WHERE id = ?',
  );

  let inserted = 0;
  let updated = 0;
  const activeIds = [];

  db.exec('BEGIN;');
  try {
    const deletedDemo = db
      .prepare('DELETE FROM food_offers WHERE store_id = ? AND is_demo = 1')
      .run(store.id).changes;

    for (const o of offers) {
      const title = String(o.title || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const desc = o.description ? String(o.description).replace(/\s+/g, ' ').trim() : null;
      const offerType = String(o.offer_type || 'Promoție').trim();
      const price = o.price !== null && o.price !== undefined && Number.isFinite(Number(o.price))
        ? Number(Number(o.price).toFixed(2))
        : null;
      const discount = o.discount_percent !== null && o.discount_percent !== undefined && Number.isFinite(Number(o.discount_percent))
        ? Math.min(100, Math.max(0, Math.round(Number(o.discount_percent))))
        : null;
      const expiresAt = o.expires_at ? String(o.expires_at).trim() : null;
      const offerUrl = o.offer_url ? String(o.offer_url).trim() : null;

      const oldPrice = o.old_price ?? null;
      const imageUrl = o.image_url || null;

      let existing = offerUrl ? findByUrl.get(store.id, offerUrl) : null;
      if (!existing) existing = findByTitle.get(store.id, title);

      if (existing) {
        updateStmt.run(title, desc, offerType, price, discount, expiresAt, offerUrl, oldPrice, imageUrl, existing.id);
        activeIds.push(existing.id);
        updated++;
      } else {
        const res = insertStmt.run(store.id, title, desc, offerType, price, discount, expiresAt, offerUrl, oldPrice, imageUrl);
        activeIds.push(Number(res.lastInsertRowid));
        inserted++;
      }
    }

    let expired = 0;
    if (activeIds.length > 0) {
      const placeholders = activeIds.map(() => '?').join(', ');
      expired = db
        .prepare(
          "UPDATE food_offers SET expired_at = datetime('now') WHERE store_id = ? AND is_demo = 0 AND expired_at IS NULL AND id NOT IN (" + placeholders + ')',
        )
        .run(store.id, ...activeIds).changes;
    }

    db.exec('COMMIT;');
    console.log(
      '[OK] ' + store.name + ' (food_offers): ' + inserted + ' inserate, ' + updated + ' actualizate, ' +
        deletedDemo + ' demo sterse' + ', ' + expired + ' expirate',
    );
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function buildTacoBellImageUrl(image) {
  return image?.url ? new URL(image.url, 'https://api.taco-bell.ro').href : null;
}

async function fetchTacoBellFoodOffers() {
  const url = 'https://taco-bell.ro/oferte/__data.json';
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
      'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error('Taco Bell __data.json a raspuns cu status ' + res.status);
  }
  const json = await res.json();
  const node = json && Array.isArray(json.nodes) ? json.nodes[1] : null;
  if (!node || !Array.isArray(node.data) || !node.data[0]) {
    throw new Error('Structura neasteptata in Taco Bell /oferte/__data.json');
  }
  const root = node.data[0];
  const rawOffers = resolveDevalue(node.data, root.offers);
  const total = resolveDevalue(node.data, root.total);
  const hasMore = resolveDevalue(node.data, root.hasMore);
  console.log('[Taco Bell] gasite=' + (Array.isArray(rawOffers) ? rawOffers.length : 0) + ', total=' + total + ', hasMore=' + hasMore);

  if (!Array.isArray(rawOffers)) return [];
  const offers = [];
  const seen = new Set();

  for (const o of rawOffers) {
    if (!o || !o.title) continue;
    const slug = String(o.slug || '').trim();
    const offerUrl = slug
      ? 'https://taco-bell.ro/oferte/' + slug
      : 'https://taco-bell.ro/oferte';
    const key = slug || String(o.title).trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const title = String(o.title).replace(/\s+/g, ' ').trim();
    const description = extractRichText(o.content) || null;
    const rawPrice = String(o.price || '').replace(/[^0-9.,]/g, '').replace(',', '.');
    const price = rawPrice && Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0
      ? Number(Number(rawPrice).toFixed(2))
      : null;

    offers.push({
      title,
      description,
      offer_type: detectFoodOfferType(title, description),
      price,
      discount_percent: null,
      expires_at: null,
      offer_url: offerUrl,
      image_url: buildTacoBellImageUrl(o.image),
    });
  }

  return offers;
}


function parseKfcOffers(json) {
  const data = json?.nodes?.[0]?.data;
  const raw = data?.[0] ? resolveDevalue(data, data[0].offers)?.data : null;
  // Structura schimbata nu inseamna "0 oferte": aruncam ca sa nu stergem ofertele salvate
  if (!Array.isArray(raw)) throw new Error('Structura neasteptata in KFC /ofertepebune/__data.json');

  const offers = raw.map((item) => {
    const a = item?.attributes || item;
    const title = String(a?.title || '').replace(/\s+/g, ' ').trim();
    if (!title) return null;
    const desc = extractRichText(a.description || a.productDescription) || null;
    const slug = String(a.slug || '').trim();
    return {
      title,
      description: desc,
      offer_type: detectFoodOfferType(title, desc),
      price: null,
      discount_percent: null,
      expires_at: null,
      offer_url: 'https://kfc.ro/ofertepebune' + (slug ? '/' + slug : '#' + encodeURIComponent(item.id || title)),
    };
  }).filter(Boolean);
  if (raw.length > 0 && offers.length === 0) throw new Error('KFC: oferte fara titlu, format necunoscut.');
  return offers;
}

async function fetchKfcFoodOffers() {
  const res = await fetch('https://kfc.ro/ofertepebune/__data.json', {
    headers: { 'User-Agent': REQUEST_HEADERS['User-Agent'], Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error('KFC ofertepebune a raspuns cu status ' + res.status);
  }
  return parseKfcOffers(await res.json());
}

// Burger King: ofertele, pozele si produsele vin din CMS-ul public Sanity; preturile din POS (gateway RBI).
// Ambele sunt cele folosite de burgerking.ro/ro/rewards/offers si nu cer autentificare.
const BK_SANITY_URL = 'https://czqk28jt.apicdn.sanity.io/v2023-08-01/data/query/prod_bk_ro';
const BK_GATEWAY_URL = 'https://euc1-prod-bk-gateway.rbictg.com/graphql';

const BK_OFFERS_QUERY = `*[_id == "feature-loyalty-offers-ui-singleton"][0].sortedSystemwideOffers[]->{
  _id, testOnly,
  "title": name.ro[0].children[0].text,
  "description": description.ro[].children[].text,
  "image": localizedImage.ro.app.asset->url,
  "combos": incentives[]->{
    "plu": vendorConfigs.partner.constantPlu,
    "slots": options[]->{ minAmount, "options": options[].option->{
      "plu": vendorConfigs.partner.constantPlu,
      "variants": options[].option->vendorConfigs.partner.constantPlu
    } }
  }
}`;

async function fetchBkJson(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Burger King a raspuns cu status ' + res.status);
  const json = await res.json();
  if (json.errors) throw new Error('Burger King: ' + json.errors[0].message);
  return json;
}

function bkGateway(query, variables) {
  return fetchBkJson(BK_GATEWAY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-ui-region': 'RO', 'x-ui-language': 'ro' },
    body: JSON.stringify({ query, variables }),
  });
}

// Pretul vechi = suma celor mai ieftine variante din fiecare slot; daca lipseste un pret, nu inventam reducere
function buildBurgerKingOffers(cmsOffers, prices) {
  return cmsOffers.filter((o) => o && o.title && o.testOnly !== true).map((o) => {
    const combo = o.combos?.[0];
    const price = prices.get(combo?.plu) ?? null;
    const slotPrices = (combo?.slots || []).map((slot) => {
      const found = (slot.options || [])
        .flatMap((opt) => [opt?.plu, ...(opt?.variants || [])])
        .map((plu) => prices.get(plu))
        .filter((p) => p > 0);
      return found.length ? Math.min(...found) * (slot.minAmount || 1) : null;
    });
    const sum = slotPrices.length && !slotPrices.includes(null) ? slotPrices.reduce((a, b) => a + b, 0) : null;
    const oldPrice = price !== null && sum > price ? Number(sum.toFixed(2)) : null;
    const title = o.title.replace(/\s+/g, ' ').trim();
    const description = (o.description || []).join(' ').trim() || null;

    return {
      title,
      description,
      offer_type: detectFoodOfferType(title, description),
      price,
      old_price: oldPrice,
      discount_percent: oldPrice ? Math.round((1 - price / oldPrice) * 100) : null,
      expires_at: null,
      image_url: o.image || null,
      offer_url: 'https://www.burgerking.ro/ro/rewards/offers#' + o._id,
    };
  });
}

async function fetchBurgerKingFoodOffers() {
  const cms = (await fetchBkJson(BK_SANITY_URL + '?query=' + encodeURIComponent(BK_OFFERS_QUERY))).result;
  if (!Array.isArray(cms)) throw new Error('Structura neasteptata in CMS-ul Burger King.');
  if (cms.length === 0) return [];

  const needed = cms.flatMap((o) => (o?.combos || []).map((c) => c?.plu)).filter(Boolean);
  // shortcut: preturile sunt din restaurantele din Bucuresti (primul gasit castiga); pentru alte orase, preturi per restaurant
  const nearby = await bkGateway(
    'query($i:RestaurantsInput){restaurants(input:$i){nodes{storeId}}}',
    { i: { first: 15, filter: 'NEARBY', coordinates: { userLat: 44.43, userLng: 26.1, searchRadius: 30000 } } },
  );
  const prices = new Map();
  for (const { storeId } of nearby.data.restaurants.nodes) {
    const menu = await bkGateway('query($s:ID!){plus(storeId:$s serviceMode:pickup){plu price}}', { s: storeId });
    for (const p of menu.data.plus || []) {
      const lei = Number(p.price) / 100;
      if (lei > 0 && !prices.has(p.plu)) prices.set(p.plu, lei);
    }
    if (prices.size && needed.every((plu) => prices.has(plu))) break;
  }
  if (!needed.some((plu) => prices.has(plu))) throw new Error('Burger King: niciun pret disponibil. Nu modific baza de date.');

  return buildBurgerKingOffers(cms, prices);
}

function expireStoreFoodOffers(db, storeSlug) {
  const store = db.prepare('SELECT id FROM stores WHERE slug = ?').get(storeSlug);
  db.prepare('DELETE FROM food_offers WHERE store_id = ? AND is_demo = 1').run(store.id);
  return db
    .prepare("UPDATE food_offers SET expired_at = datetime('now') WHERE store_id = ? AND expired_at IS NULL")
    .run(store.id).changes;
}

// ---------- Magazine adaugate in decembrie 2026 ----------

const BROWSER_HEADERS = {
  'User-Agent': REQUEST_HEADERS['User-Agent'],
  Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8',
};
const MAX_PER_FEED = 120;

async function fetchOk(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { ...BROWSER_HEADERS, ...init.headers },
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) throw Object.assign(new Error(url + ' a raspuns cu status ' + res.status), { status: res.status });
  return res;
}

// Pastreaza doar reducerile reale cu poza si link; altfel null
function toSaleItem({ oldPrice, newPrice, ...item }) {
  const discountPercent = Math.round((1 - newPrice / oldPrice) * 100);
  if (!(newPrice > 0 && oldPrice > newPrice && discountPercent >= 1)) return null;
  if (discountPercent > 75) return null; // la aceste magazine, aproape sigur o greseala de pret
  if (!/^https:\/\//.test(item.image_url || '') || !/^https:\/\//.test(item.product_url || '')) return null;
  return {
    gender: null,
    ...item,
    old_price: Number(oldPrice.toFixed(2)),
    new_price: Number(newPrice.toFixed(2)),
    discount_percent: discountPercent,
  };
}

function uniqueItems(items) {
  return [...new Map(items.filter(Boolean).map((i) => [i.external_id, i])).values()];
}

// Acelasi model in mai multe culori: adauga culoarea in nume
function nameColorVariants(items) {
  const counts = new Map();
  for (const i of items) counts.set(i.name, (counts.get(i.name) || 0) + 1);
  return items.map(({ _colorName, ...i }) =>
    counts.get(i.name) > 1 && _colorName ? { ...i, name: i.name + ' (' + _colorName.toLowerCase() + ')' } : i,
  );
}

// Inditex: ID-urile sunt magazinul si catalogul de Romania (alte ID-uri inseamna alta tara si alta moneda)
const INDITEX_STORES = {
  stradivarius: { site: 'https://www.stradivarius.com', ids: '55009573/50331065' },
  'massimo-dutti': { site: 'https://www.massimodutti.com', ids: '35009473/30359501' },
};

// ID-urile categoriilor de reduceri se schimba la fiecare sezon, deci le cautam dupa nume
function findInditexSaleCategories(categories) {
  const ids = [];
  const walk = (list, insideSale) => {
    for (const c of list || []) {
      const name = normalizeDmText(c.name);
      const isSale = /soldari|reduceri|preturi speciale|special prices|\bsale\b/.test(name);
      if (isSale || (insideSale && /toate|view all/.test(name))) ids.push(c.viewCategoryId || c.id);
      walk(c.subcategories, isSale);
    }
  };
  walk(categories, false);
  return [...new Set(ids)];
}

async function fetchInditexProducts(slug) {
  const { site, ids } = INDITEX_STORES[slug];
  const query = 'appId=2&languageId=-21&locale=ro_RO';
  const tree = await (await fetchOk(`${site}/itxrest/2/catalog/store/${ids}/category?typeCatalog=1&${query}`)).json();
  const api = `${site}/itxrest/3/catalog/store/${ids}`;
  const items = [];

  for (const categoryId of findInditexSaleCategories(tree.categories)) {
    const list = await fetchOk(`${api}/category/${categoryId}/product?showProducts=false&${query}`)
      .then((res) => res.json())
      .catch((err) => {
        if (err.status === 404) return {}; // categorie ramasa in meniu, dar inchisa
        throw err;
      });
    const productIds = (list.productIds || []).slice(0, 2 * MAX_PER_FEED);
    for (let i = 0; i < productIds.length; i += 20) {
      const batch = productIds.slice(i, i + 20).join('%2C');
      const data = await (await fetchOk(`${api}/productsArray?categoryId=${categoryId}&productIds=${batch}&${query}`)).json();
      for (const p of data.products || []) {
        const bp = p.bundleProductSummaries?.[0] || p;
        const offer = p.name && extractBershkaOffer(p, bp);
        const path = p.productUrl || bp.productUrl;
        if (!offer || !path) continue;
        const guessed = guessHmSubcategoryFromName(p.name);
        items.push(toSaleItem({
          external_id: slug + '-' + p.id,
          name: normalizeBershkaTitle(p.name),
          subcategory: guessed !== 'Altele' ? guessed : mapPbSubcategory(p.familyName),
          gender: mapBershkaGender(p.sectionNameEN),
          image_url: extractBershkaImage(bp, offer.colorId),
          product_url: `${site}/ro/${path}?cS=${offer.colorId}&pelement=${p.id}`,
          oldPrice: offer.oldPrice,
          newPrice: offer.newPrice,
          _colorName: bp.detail?.colors?.find((c) => c.id === offer.colorId)?.name,
        }));
      }
    }
  }
  return nameColorVariants(uniqueItems(items));
}

// Grupul LPP: catalogul vine ca JSON in pagina de reduceri
const LPP_FEEDS = {
  reserved: [
    ['https://www.reserved.com/ro/ro/promotie/femei', 'femei'],
    ['https://www.reserved.com/ro/ro/promotie/barbati', 'barbati'],
  ],
  cropp: [
    ['https://www.cropp.com/ro/ro/promotii/pentru-ea/afisare-tot', 'femei'],
    ['https://www.cropp.com/ro/ro/promotii/pentru-el/afisare-tot', 'barbati'],
  ],
  house: [
    ['https://www.housebrand.com/ro/ro/sale/haine-pentru-femei/vezi-toate', 'femei'],
    ['https://www.housebrand.com/ro/ro/sale/haine-pentru-barbati/vezi-toate', 'barbati'],
  ],
  mohito: [['https://www.mohito.com/ro/ro/sale', 'femei']],
};
const LPP_CRAWL_DELAY_MS = 10000; // cerut de robots.txt

function parseLppPage(html, slug, gender) {
  const catalog = html.indexOf('window.getCatalogData');
  const list = catalog === -1 ? null : /\bproducts:\s*\[/.exec(html.slice(catalog));
  if (!list) throw new Error(slug + ': pagina de reduceri are alta structura.');
  const products = extractJson(html, catalog + list.index + list[0].length - 1);

  return products.map((p) => {
    const color = p.colorOptions?.find((c) => c.sku === p.sku);
    if (color?.isInStock === false) return null;
    return toSaleItem({
      external_id: slug + '-' + p.id,
      name: p.name,
      subcategory: guessHmSubcategoryFromName(p.name),
      gender,
      image_url: p.images?.['850']?.front || p.firstPhoto?.sizes?.medium,
      product_url: p.url,
      // historyPrice = cel mai mic pret din ultimele 30 de zile; pretul taiat de magazin poate fi mai vechi
      oldPrice: Math.min(p.historyPrice, parseDmPrice(p.price)),
      newPrice: parseDmPrice(p.final_price),
      _colorName: color?.color?.name,
    });
  });
}

async function fetchLppProducts(slug) {
  const items = [];
  for (const [url, gender] of LPP_FEEDS[slug]) {
    if (items.length > 0) await new Promise((resolve) => setTimeout(resolve, LPP_CRAWL_DELAY_MS));
    const page = parseLppPage(await (await fetchOk(url)).text(), slug, gender);
    items.push(...page.filter(Boolean).slice(0, MAX_PER_FEED));
  }
  return nameColorVariants(uniqueItems(items));
}

function parseOfficeShoes(html, gender) {
  return html.split('id="proid-').slice(1).map((card) => {
    const link = /href="([^"]+)"\s+title="([^"]+)"\s+class="send-search"/i.exec(card);
    const price = /data-old="([\d.]+)"\s+data-new="([\d.]+)"/.exec(card);
    if (!link || !price) return null;
    const name = decodeBasicHtml(link[2]);
    const guessed = guessHmSubcategoryFromName(name.replace(/^Tommy Jeans/, ''));
    return toSaleItem({
      external_id: 'office-shoes-' + parseInt(card, 10),
      name,
      subcategory: ['Ghete', 'Adidași', 'Papuci'].includes(guessed) ? guessed : 'Încălțăminte',
      gender,
      image_url: /data-img-article-main="([^"]+)"/.exec(card)?.[1],
      product_url: new URL(link[1]).href,
      oldPrice: Number(price[1]),
      newPrice: Number(price[2]),
    });
  });
}

async function fetchOfficeShoesProducts() {
  const items = [];
  for (const [path, gender] of [['dama/8531967', 'femei'], ['barbati/8532086', 'barbati']]) {
    const res = await fetchOk(`https://www.officeshoes.ro/pantofi-discount-${path}/48/order_asc?page=2`);
    items.push(...parseOfficeShoes(await res.text(), gender).filter(Boolean).slice(0, MAX_PER_FEED));
  }
  return uniqueItems(items);
}

// Magento: regular_price este pretul anterior al magazinului; PRP-ul sta separat, in msrp.
// La pachete pretul taiat este suma produselor, nu un pret practicat, deci le sarim.
async function fetchMagentoProducts(site, extraFields, toFields) {
  const items = [];
  for (let page = 1, totalPages = 1; page <= totalPages; page++) {
    const query = `{products(filter:{price:{from:"1"}},pageSize:50,currentPage:${page}){
      page_info{total_pages}
      items{sku name url_key url_suffix __typename stock_status small_image{url} categories{name} ${extraFields}
        price_range{minimum_price{regular_price{value currency} final_price{value}}}}}}`;
    const res = await fetchOk(site + '/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    const json = await res.json();
    if (!json.data?.products) throw new Error(site + ': ' + (json.errors?.[0]?.message || 'raspuns neasteptat'));
    totalPages = json.data.products.page_info.total_pages;

    for (const p of json.data.products.items) {
      const { regular_price: old, final_price: now } = p.price_range.minimum_price;
      if (!/^(Simple|Configurable)Product$/.test(p.__typename)) continue;
      if (p.stock_status !== 'IN_STOCK' || old.currency !== 'RON') continue;
      if (p.msrp && old.value > p.msrp - 1) continue; // pretul "anterior" este chiar PRP-ul
      items.push(toSaleItem({
        image_url: p.small_image?.url,
        product_url: `${site}/${p.url_key}${p.url_suffix || ''}`,
        oldPrice: old.value,
        newPrice: now.value,
        ...toFields(p),
      }));
    }
  }
  return uniqueItems(items);
}

function fetchTefalProducts() {
  return fetchMagentoProducts('https://www.tefal.ro', 'msrp', (p) => ({
    external_id: 'tefal-' + p.sku,
    name: p.name.split(/, | - /)[0], // restul numelui sunt specificatii
    subcategory: p.categories?.at(-1)?.name || 'Electrocasnice',
  }));
}

// Numele este doar "Lotiune de corp"; parfumul apare numai la inceputul linkului
function buildBbwName(name, urlKey) {
  const type = name.toLowerCase().replace(/[ăâ]/g, 'a').replace(/î/g, 'i').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const end = urlKey.indexOf('-' + type);
  if (end < 1) return name;
  const scent = urlKey.slice(0, end).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return name + ' ' + scent;
}

function fetchBathAndBodyWorksProducts() {
  return fetchMagentoProducts('https://bathandbodyworks.ro', '', (p) => ({
    external_id: 'bath-and-body-works-' + p.sku,
    name: buildBbwName(p.name, p.url_key).replace('Balsam do ciała', 'Balsam de corp'), // netradus de magazin
    subcategory: p.name,
    gender: mapDmGender(p.name),
  }));
}

async function fetchShopifyProducts(site, slug, skip, toFields) {
  const items = [];
  for (let page = 1; ; page++) {
    const { products } = await (await fetchOk(`${site}/products.json?limit=250&page=${page}`)).json();
    for (const p of products) {
      const variant = pickBestIstyleVariant(p.variants?.filter((v) => v.available));
      if (!variant || skip(p)) continue;
      items.push(toSaleItem({
        external_id: slug + '-' + p.id,
        name: p.title.trim(),
        image_url: p.images?.[0]?.src,
        product_url: `${site}/products/${encodeURIComponent(p.handle)}`,
        oldPrice: Number(variant.compare_at_price),
        newPrice: Number(variant.price),
        ...toFields(p),
      }));
    }
    if (products.length < 250) return uniqueItems(items);
  }
}

function mapHomeTechSubcategory(type, title) {
  const s = normalizeDmText(type + ' ' + title);
  if (/accessories|\bkit\b|lavet|perie|pungi|solutie|carp[ae]|\bmop roborock/.test(s)) return 'Accesorii';
  if (/mower|tuns iarba/.test(s)) return 'Roboți de tuns iarba';
  if (/purif/.test(s)) return 'Purificatoare de aer';
  if (/robot|dreame? (x|l|f|aqua)\d/.test(s)) return 'Aspiratoare robot';
  if (/vacuum|aspirator|dreame? [ghntz]\d/.test(s)) return 'Aspiratoare verticale';
  if (/airstyle|pocket|dazzle|personal care/.test(s)) return 'Îngrijirea părului';
  return 'Electrocasnice mici';
}

// La pachete (bundle, seturi cadou) pretul taiat este suma produselor, nu un pret practicat
const isBundle = (p) => /bundle|aktionspreis/i.test(p.title);
const homeTechFields = (p) => ({ subcategory: mapHomeTechSubcategory(p.product_type, p.title) });

function fetchLoccitaneProducts() {
  return fetchShopifyProducts(
    'https://ro.loccitane.com',
    'loccitane',
    (p) => p.tags.includes('Colectie_Cadouri'),
    (p) => ({ subcategory: mapDmSubcategory(p.title), gender: mapDmGender(p.title) }),
  );
}

function parseYvesRocher(html) {
  const cards = [...html.matchAll(/data-yr-product-card-payload>([\s\S]*?)<\/script>/g)];
  return cards.map(([, json]) => {
    const { props, attributes } = JSON.parse(json);
    if (!props.isPurchasable || !props.price?.original || !props.price.discounted) return null;
    const url = attributes['data-product-url'];
    const lei = (text) => parseFloat(text.replace(/,/g, ''));
    const path = new URL(url).pathname;
    const section = path.split('/')[1];
    const range = props.productRange?.name;
    let name = props.cardTitle.productName;
    // "Apa de toaleta 100 ml" nu spune care parfum este
    if (section === 'parfum' && range && !name.toLowerCase().includes(range.toLowerCase())) name += ' ' + range;
    return toSaleItem({
      external_id: 'yves-rocher-' + props.productCode,
      name,
      subcategory: section === 'c' ? mapDmSubcategory(name) : toReadableTitle(section.replaceAll('-', ' ')),
      gender: mapDmGender(name + ' ' + path.replace('masculine', 'masculin')),
      image_url: props.media?.src,
      product_url: url,
      oldPrice: lei(props.price.original),
      newPrice: lei(props.price.discounted),
    });
  });
}

async function fetchYvesRocherProducts() {
  const site = 'https://www.yves-rocher.ro';
  const home = await (await fetchOk(site + '/')).text();
  // codul campaniei se schimba (sales-06, ...), deci il luam din meniu
  const sale = /href="[^"]*(\/c\/sales-[\w-]+)"/.exec(home)?.[1];
  if (!sale) throw new Error('Yves Rocher nu are acum o pagina de reduceri.');
  const items = [];
  for (let page = 0, totalPages = 1; page < totalPages; page++) {
    const html = await (await fetchOk(`${site}${sale}?page=${page}`)).text();
    totalPages = Number(/totalPages\\?"\s*:\s*(\d+)/.exec(html)?.[1] || 1);
    items.push(...parseYvesRocher(html));
  }
  return uniqueItems(items);
}

async function fetchFlormarProducts() {
  const res = await fetchOk('https://flormar.ro/wp-json/wc/store/v1/products?on_sale=true&per_page=100');
  return uniqueItems((await res.json()).map((p) => {
    const unit = 10 ** p.prices.currency_minor_unit;
    if (!p.is_in_stock) return null;
    return toSaleItem({
      external_id: 'flormar-' + p.id,
      name: decodeBasicHtml(p.name),
      subcategory: mapDmSubcategory(p.name + ' ' + p.categories.map((c) => c.name).join(' ')),
      gender: mapDmGender(p.name),
      image_url: p.images?.[0]?.src,
      product_url: p.permalink,
      oldPrice: Number(p.prices.regular_price) / unit,
      newPrice: Number(p.prices.price) / unit,
    });
  }));
}

const PRODUCT_FETCHERS = {
  zara: fetchZaraProducts,
  bershka: fetchBershkaProducts,
  'pull-and-bear': fetchPullAndBearProducts,
  hm: fetchHmProducts,
  nike: fetchNikeProducts,
  reserved: () => fetchLppProducts('reserved'),
  cropp: () => fetchLppProducts('cropp'),
  house: () => fetchLppProducts('house'),
  mohito: () => fetchLppProducts('mohito'),
  stradivarius: () => fetchInditexProducts('stradivarius'),
  'massimo-dutti': () => fetchInditexProducts('massimo-dutti'),
  'office-shoes': fetchOfficeShoesProducts,
  istyle: fetchIstyleProducts,
  altex: fetchAltexProducts,
  tefal: fetchTefalProducts,
  dreame: () => fetchShopifyProducts('https://ro.dreametech.com', 'dreame', isBundle, homeTechFields),
  roborock: () => fetchShopifyProducts('https://ro.roborock.com', 'roborock', isBundle, homeTechFields),
  douglas: fetchDouglasProducts,
  dm: fetchDmProducts,
  'bath-and-body-works': fetchBathAndBodyWorksProducts,
  'yves-rocher': fetchYvesRocherProducts,
  flormar: fetchFlormarProducts,
  loccitane: fetchLoccitaneProducts,
};

const FOOD_FETCHERS = {
  'taco-bell': fetchTacoBellFoodOffers,
  kfc: fetchKfcFoodOffers,
  'burger-king': fetchBurgerKingFoodOffers,
};

// Magazinele noi apar in baza la primul sync, fara seed (seed-ul ar aduce inapoi produse demo)
function registerStores(db) {
  const addCategory = db.prepare('INSERT INTO categories (slug, name, type) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING');
  const addStore = db.prepare(`
    INSERT INTO stores (category_id, slug, name, official_url)
    VALUES ((SELECT id FROM categories WHERE slug = ?), ?, ?, ?) ON CONFLICT(slug) DO NOTHING
  `);
  for (const c of CATEGORIES) addCategory.run(c.slug, c.name, c.type);
  for (const s of STORES) addStore.run(s.categorySlug, s.slug, s.name, s.officialUrl);
}

// Ofertele expirate raman 90 de zile (istoric de pret); cele din favorite sau cos, pana le scoate utilizatorul
function purgeExpired(db) {
  for (const [table, column] of [['products', 'product_id'], ['food_offers', 'food_offer_id']]) {
    db.prepare(`
      DELETE FROM ${table}
      WHERE expired_at < datetime('now', '-90 days')
        AND id NOT IN (SELECT ${column} FROM favorite_items WHERE ${column} IS NOT NULL)
        AND id NOT IN (SELECT ${column} FROM cart_items WHERE ${column} IS NOT NULL)
    `).run();
  }
}

async function syncStore(db, slug) {
  if (PRODUCT_FETCHERS[slug]) {
    saveStoreProducts(db, slug, await PRODUCT_FETCHERS[slug]());
    return;
  }
  const offers = await FOOD_FETCHERS[slug]();
  // KFC si Burger King pot avea legitim 0 oferte active
  if (offers.length === 0 && slug !== 'taco-bell') {
    console.log(`[${slug}] 0 oferte active (${expireStoreFoodOffers(db, slug)} expirate).`);
  } else {
    saveStoreFoodOffers(db, slug, offers);
  }
}

async function main() {
  const db = initDb();
  ensureSyncColumns(db);
  registerStores(db);

  // ex: node src/sync.js douglas dm (fara argumente: toate magazinele)
  const all = [...Object.keys(PRODUCT_FETCHERS), ...Object.keys(FOOD_FETCHERS)];
  const only = process.argv.slice(2);
  const unknown = only.filter((slug) => !all.includes(slug));
  if (unknown.length > 0) throw new Error('Magazine necunoscute: ' + unknown.join(', '));

  // In paralel: fiecare magazin are alt server, iar salvarea in baza este sincrona
  const failed = [];
  await Promise.all((only.length ? only : all).map(async (slug) => {
    try {
      await syncStore(db, slug);
      db.prepare("UPDATE stores SET synced_at = datetime('now') WHERE slug = ?").run(slug);
    } catch (err) {
      failed.push(slug);
      console.error(`[EROARE ${slug}]`, err.message);
    }
  }));
  purgeExpired(db);

  // Doar pe calculatorul de acasa (CATALOG_PUBLISH=1 in .env)
  if (process.env.CATALOG_PUBLISH === '1') {
    try {
      require('./catalog-snapshot').publishCatalog(db);
      console.log('Catalog publicat pentru site.');
      // Cu linkul din Render in .env, site-ul se republica imediat, nu abia a doua zi
      if (process.env.RENDER_DEPLOY_HOOK) {
        const res = await fetch(process.env.RENDER_DEPLOY_HOOK, { method: 'POST', signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`Render a raspuns HTTP ${res.status}`);
        console.log('Site-ul se actualizeaza in cateva minute.');
      }
    } catch (err) {
      console.error('[EROARE CATALOG]', err.message);
      process.exitCode = 1;
    }
  }

  console.log('Sincronizare terminata.' + (failed.length ? ' Neactualizate (au ramas datele vechi): ' + failed.join(', ') : ''));
  if (failed.length) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[EROARE SYNC]', err.message);
    process.exit(1);
  });
}

module.exports = {
  parseKfcOffers,
  buildBurgerKingOffers,
  mapIstyleSubcategory,
  buildAltexProductUrl,
  buildTacoBellImageUrl,
  extractDouglasPrices,
  toSaleItem,
  findInditexSaleCategories,
  parseLppPage,
  buildBbwName,
  registerStores,
  ensureSyncColumns,
  saveStoreProducts,
  purgeExpired,
  PRODUCT_FETCHERS,
  FOOD_FETCHERS,
};
