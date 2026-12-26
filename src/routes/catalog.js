const express = require('express');
const { getDb } = require('../db');
const { optionalAuth } = require('../middleware/auth');
const { searchTerms } = require('../text');

const router = express.Router();

function parseNonNegativeNumber(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return num;
}

function normalizeFilterValue(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function isAllValue(value) {
  return value === '' || value.toLowerCase() === 'toate';
}

const PRODUCT_SORT_CLAUSES = {
  discount_desc: 'p.discount_percent DESC, p.new_price ASC, p.id ASC',
  price_asc: 'p.new_price ASC, p.discount_percent DESC, p.id ASC',
  price_desc: 'p.new_price DESC, p.discount_percent DESC, p.id ASC',
  name_asc: 'fold(p.name) ASC, p.id ASC',
};

// "Nou" inseamna aparut in ultimele 24 de ore, adica de la ultimul sync zilnic
const IS_NEW = "COALESCE(p.new_since > datetime('now', '-1 day'), 0)";

const PRODUCT_COLUMNS = `
  p.id, p.store_id, p.name, p.subcategory, p.gender, p.image_url, p.old_price, p.new_price,
  p.discount_percent, p.product_url, p.is_demo, p.created_at, ${IS_NEW} AS is_new,
  (SELECT MIN(h.new_price) FROM price_history h WHERE h.product_id = p.id) AS lowest_price,
  s.name AS store_name, s.slug AS store_slug, s.official_url, c.slug AS category_slug`;

const PRODUCT_TABLES = `
  products p
  JOIN stores s ON s.id = p.store_id
  JOIN categories c ON c.id = s.category_id`;

const MAX_PAGE_SIZE = 96;

const FOOD_SORT_CLAUSES = {
  expires_asc: 'expires_at IS NULL ASC, expires_at ASC, id ASC',
  price_asc: 'price IS NULL ASC, price ASC, expires_at IS NULL ASC, expires_at ASC',
  newest: 'created_at DESC, id DESC',
};

// Adauga cate o conditie pentru fiecare cuvant cautat
function addSearch(conditions, params, textSql, query) {
  for (const variants of searchTerms(query)) {
    conditions.push(`(${variants.map(() => `instr(fold(${textSql}), ?) > 0`).join(' OR ')})`);
    params.push(...variants);
  }
}

function markUserState(db, userId, rows) {
  const favorites = new Set();
  const cart = new Map();
  if (userId) {
    const saved = db.prepare('SELECT product_id FROM favorite_items WHERE user_id = ? AND product_id IS NOT NULL');
    for (const row of saved.all(userId)) favorites.add(row.product_id);
    const inCart = db.prepare('SELECT product_id, quantity FROM cart_items WHERE user_id = ? AND product_id IS NOT NULL');
    for (const row of inCart.all(userId)) cart.set(row.product_id, row.quantity);
  }
  return rows.map((row) => ({
    ...row,
    is_new: Boolean(row.is_new),
    is_favorite: favorites.has(row.id),
    cart_quantity: cart.get(row.id) || 0,
  }));
}

function toList(value) {
  return [value].flat().map(normalizeFilterValue).filter((entry) => !isAllValue(entry));
}

/**
 * Produsele dintr-un magazin, dintr-o categorie sau din tot catalogul (scope), filtrate, sortate si paginate.
 * Valorile disponibile in filtre tin cont doar de scope, nu si de filtrele alese.
 */
function listProducts(db, userId, scope, query) {
  const conditions = ['p.expired_at IS NULL', ...scope.conditions];
  const params = [...scope.params];
  const inScope = conditions.join(' AND ');
  const distinct = (column) =>
    db
      .prepare(`SELECT DISTINCT ${column} AS value FROM ${PRODUCT_TABLES} WHERE ${inScope} AND TRIM(${column}) != '' ORDER BY fold(${column})`)
      .all(...scope.params)
      .map((row) => row.value);
  const filters = {
    subcategories: distinct('p.subcategory'),
    genders: distinct('p.gender'),
    stores: db
      .prepare(`SELECT DISTINCT s.slug, s.name FROM ${PRODUCT_TABLES} WHERE ${inScope} ORDER BY fold(s.name)`)
      .all(...scope.params),
  };

  addSearch(conditions, params, "p.name || ' ' || COALESCE(p.subcategory, '') || ' ' || s.name", normalizeFilterValue(query.q));

  // ?subcategory=a&subcategory=b
  for (const [column, values] of [['p.subcategory', toList(query.subcategory)], ['s.slug', toList(query.store)]]) {
    if (values.length === 0) continue;
    conditions.push(`LOWER(${column}) IN (${values.map(() => 'LOWER(?)').join(', ')})`);
    params.push(...values);
  }

  const gender = normalizeFilterValue(query.gender);
  if (!isAllValue(gender)) {
    conditions.push('LOWER(p.gender) = LOWER(?)');
    params.push(gender);
  }

  for (const [sql, value] of [
    ['p.new_price >= ?', query.minPrice],
    ['p.new_price <= ?', query.maxPrice],
    ['p.discount_percent >= ?', query.minDiscount],
  ]) {
    const number = parseNonNegativeNumber(value);
    if (number === null) continue;
    conditions.push(sql);
    params.push(number);
  }

  if (query.isNew === '1') conditions.push(IS_NEW);

  const where = conditions.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n FROM ${PRODUCT_TABLES} WHERE ${where}`).get(...params).n;

  // limit lipsa sau 0 = toate produsele
  const limit = Math.min(MAX_PAGE_SIZE, Math.floor(parseNonNegativeNumber(query.limit) || 0));
  const pages = limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
  const page = Math.min(Math.max(1, Math.floor(parseNonNegativeNumber(query.page) || 1)), pages);
  const orderBy = PRODUCT_SORT_CLAUSES[normalizeFilterValue(query.sort)] || PRODUCT_SORT_CLAUSES.discount_desc;

  const rows = db
    .prepare(`SELECT ${PRODUCT_COLUMNS} FROM ${PRODUCT_TABLES} WHERE ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit || -1, (page - 1) * limit);

  return { items: markUserState(db, userId, rows), total, page, pages, filters };
}

function getFavoriteOfferIds(db, userId) {
  if (!userId) return new Set();
  const rows = db
    .prepare('SELECT food_offer_id FROM favorite_items WHERE user_id = ? AND food_offer_id IS NOT NULL')
    .all(userId);
  return new Set(rows.map((row) => row.food_offer_id));
}

/**
 * GET /api/products?category=<slug>&q=...
 * Produse din toate magazinele, cu aceleasi filtre ca la un magazin. Cautarea intoarce si ofertele de mancare.
 */
router.get('/products', optionalAuth, (req, res, next) => {
  try {
    const db = getDb();
    const userId = req.user ? req.user.id : null;
    const categorySlug = normalizeFilterValue(req.query.category);
    const q = normalizeFilterValue(req.query.q);
    const scope = { conditions: [], params: [] };
    let category = null;

    if (categorySlug !== '') {
      category = db
        .prepare("SELECT id, slug, name, type FROM categories WHERE LOWER(slug) = LOWER(?) AND type = 'products'")
        .get(categorySlug);
      if (!category) {
        return res.status(404).json({ error: 'Categoria nu a fost găsită.' });
      }
      scope.conditions.push('c.id = ?');
      scope.params.push(category.id);
    }

    let foodOffers = [];
    if (q !== '' && !category) {
      const conditions = ['fo.expired_at IS NULL'];
      const params = [];
      addSearch(conditions, params, "fo.title || ' ' || COALESCE(fo.description, '') || ' ' || s.name", q);
      const favorites = getFavoriteOfferIds(db, userId);
      foodOffers = db
        .prepare(`
          SELECT fo.*, s.name AS store_name, s.slug AS store_slug, s.official_url
          FROM food_offers fo JOIN stores s ON s.id = fo.store_id
          WHERE ${conditions.join(' AND ')}
          ORDER BY fo.price IS NULL, fo.price, fo.id
        `)
        .all(...params)
        .map((offer) => ({ ...offer, is_favorite: favorites.has(offer.id) }));
    }

    const limit = parseNonNegativeNumber(req.query.limit) || 24; // fara "toate": ar fi mii de produse
    return res.json({
      category,
      type: 'products',
      foodOffers,
      ...listProducts(db, userId, scope, { ...req.query, limit }),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/highlights
 * Pentru prima pagina: cea mai mare reducere din fiecare magazin (primele 10), noutatile si ora actualizarii.
 */
router.get('/highlights', optionalAuth, (req, res, next) => {
  try {
    const db = getDb();
    const deals = db
      .prepare(`
        SELECT * FROM (
          SELECT ${PRODUCT_COLUMNS},
            ROW_NUMBER() OVER (PARTITION BY p.store_id ORDER BY p.discount_percent DESC, p.new_price ASC, p.id ASC) AS store_rank
          FROM ${PRODUCT_TABLES}
          WHERE p.expired_at IS NULL AND p.discount_percent > 0
        )
        WHERE store_rank = 1
        ORDER BY discount_percent DESC, new_price ASC
        LIMIT 10
      `)
      .all();
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM products p WHERE p.expired_at IS NULL AND ${IS_NEW}`).get();
    const { synced_at } = db.prepare('SELECT MAX(synced_at) AS synced_at FROM stores').get();
    return res.json({ deals: markUserState(db, req.user ? req.user.id : null, deals), new_count: n, synced_at });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/categories
 * Returneaza toate categoriile si numarul de magazine din fiecare.
 */
router.get('/categories', (req, res, next) => {
  try {
    const db = getDb();
    const categories = db
      .prepare(`
        SELECT
          c.id,
          c.slug,
          c.name,
          c.type,
          COUNT(s.id) AS store_count
        FROM categories c
        LEFT JOIN stores s ON s.category_id = c.id
        GROUP BY c.id
        ORDER BY c.id ASC
      `)
      .all();

    res.json({ categories, total: categories.length });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stores
 * Returneaza magazinele; suporta filtrare optionala dupa ?category=<slug|id>.
 */
router.get('/stores', optionalAuth, (req, res, next) => {
  try {
    const db = getDb();
    const categoryParam = normalizeFilterValue(req.query.category);
    const userId = req.user ? req.user.id : null;

    let whereClause = '';
    const params = [];

    if (categoryParam !== '') {
      let categoryRow = null;
      if (/^\d+$/.test(categoryParam)) {
        categoryRow = db
          .prepare('SELECT id FROM categories WHERE id = ?')
          .get(Number(categoryParam));
      } else {
        categoryRow = db
          .prepare('SELECT id FROM categories WHERE LOWER(slug) = LOWER(?)')
          .get(categoryParam);
      }

      if (!categoryRow) {
        return res.status(400).json({
          error: 'Categoria specificată este invalidă sau nu există.',
        });
      }

      whereClause = 'WHERE s.category_id = ?';
      params.push(categoryRow.id);
    }

    const queryParams = userId ? [userId, ...params] : params;
    const favoriteJoin = userId
      ? 'LEFT JOIN favorite_stores fs ON fs.store_id = s.id AND fs.user_id = ?'
      : '';
    const favoriteSelect = userId
      ? 'CASE WHEN fs.store_id IS NOT NULL THEN 1 ELSE 0 END AS is_favorite'
      : '0 AS is_favorite';
    const orderBy = userId
      ? 'is_favorite DESC, c.id ASC, s.id ASC'
      : 'c.id ASC, s.id ASC';

    const stores = db
      .prepare(`
        SELECT
          s.id,
          s.slug,
          s.name,
          s.official_url,
          s.category_id,
          c.slug AS category_slug,
          c.name AS category_name,
          c.type AS category_type,
          CASE
            WHEN c.type = 'food' THEN (
              SELECT COUNT(*) FROM food_offers fo WHERE fo.store_id = s.id AND fo.expired_at IS NULL
            )
            ELSE (
              SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.expired_at IS NULL
            )
          END AS items_count,
          ${favoriteSelect}
        FROM stores s
        JOIN categories c ON c.id = s.category_id
        ${favoriteJoin}
        ${whereClause}
        ORDER BY ${orderBy}
      `)
      .all(...queryParams)
      .map((row) => ({
        ...row,
        is_favorite: Boolean(row.is_favorite),
      }));

    res.json({ stores, total: stores.length });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stores/:slug/items
 * Returneaza informatiile magazinului, categoria, produsele/ofertele filtrate si metadate pentru filtre.
 */
router.get('/stores/:slug/items', optionalAuth, (req, res, next) => {
  try {
    const db = getDb();
    const slug = normalizeFilterValue(req.params.slug);
    const userId = req.user ? req.user.id : null;

    const storeRow = db
      .prepare(`
        SELECT
          s.id,
          s.slug,
          s.name,
          s.official_url,
          s.category_id,
          s.synced_at,
          c.slug AS category_slug,
          c.name AS category_name,
          c.type AS category_type
        FROM stores s
        JOIN categories c ON c.id = s.category_id
        WHERE LOWER(s.slug) = LOWER(?)
      `)
      .get(slug);

    if (!storeRow) {
      return res.status(404).json({ error: 'Magazinul nu a fost găsit.' });
    }

    const isStoreFavorite = userId
      ? Boolean(
          db
            .prepare('SELECT 1 AS found FROM favorite_stores WHERE user_id = ? AND store_id = ?')
            .get(userId, storeRow.id),
        )
      : false;

    const store = {
      id: storeRow.id,
      slug: storeRow.slug,
      name: storeRow.name,
      official_url: storeRow.official_url,
      category_id: storeRow.category_id,
      synced_at: storeRow.synced_at,
      is_favorite: isStoreFavorite,
    };

    const category = {
      id: storeRow.category_id,
      slug: storeRow.category_slug,
      name: storeRow.category_name,
      type: storeRow.category_type,
    };

    if (category.type === 'food') {
      const conditions = ['store_id = ?', 'expired_at IS NULL'];
      const params = [store.id];

      addSearch(conditions, params, "title || ' ' || COALESCE(description, '')", normalizeFilterValue(req.query.q));

      const offerType = normalizeFilterValue(req.query.offerType);
      if (!isAllValue(offerType)) {
        const normalizedOfferType = offerType.toLowerCase();
        if (
          normalizedOfferType === 'sub 25 ron' ||
          normalizedOfferType === 'sub_25_ron' ||
          normalizedOfferType === 'sub-25-ron'
        ) {
          conditions.push(
            "( (price IS NOT NULL AND price <= 25) OR LOWER(offer_type) = 'sub 25 ron' OR LOWER(title) LIKE '%sub 25 ron%' )",
          );
        } else {
          conditions.push('LOWER(offer_type) = LOWER(?)');
          params.push(offerType);
        }
      }

      const sortParam = normalizeFilterValue(req.query.sort).toLowerCase();
      const orderBy = FOOD_SORT_CLAUSES[sortParam] || FOOD_SORT_CLAUSES.expires_asc;

      const favoriteFoodIds = getFavoriteOfferIds(db, userId);

      const items = db
        .prepare(`
          SELECT
            id,
            store_id,
            title,
            description,
            offer_type,
            price,
            discount_percent,
            expires_at,
            offer_url,
            old_price,
            image_url,
            is_demo,
            created_at
          FROM food_offers
          WHERE ${conditions.join(' AND ')}
          ORDER BY ${orderBy}
        `)
        .all(...params)
        .map((item) => ({
          ...item,
          is_favorite: favoriteFoodIds.has(item.id),
        }));

      const distinctOfferTypes = db
        .prepare(`
          SELECT DISTINCT offer_type
          FROM food_offers
          WHERE store_id = ? AND expired_at IS NULL AND offer_type IS NOT NULL AND TRIM(offer_type) != ''
          ORDER BY offer_type ASC
        `)
        .all(store.id)
        .map((row) => row.offer_type);

      const hasSub25 = db
        .prepare(`
          SELECT 1 AS found
          FROM food_offers
          WHERE store_id = ? AND expired_at IS NULL AND (
            (price IS NOT NULL AND price <= 25)
            OR LOWER(offer_type) = 'sub 25 ron'
            OR LOWER(title) LIKE '%sub 25 ron%'
          )
          LIMIT 1
        `)
        .get(store.id);

      const offerTypes = [...distinctOfferTypes];
      if (hasSub25 && !offerTypes.some((t) => t.toLowerCase() === 'sub 25 ron')) {
        offerTypes.push('Sub 25 RON');
      }

      return res.json({
        store,
        category,
        type: 'food',
        items,
        total: items.length,
        filters: {
          offerTypes,
        },
      });
    }

    // Produse (Haine, Tehnologie, Cosmetice)
    return res.json({
      store,
      category,
      type: 'products',
      ...listProducts(db, userId, { conditions: ['p.store_id = ?'], params: [store.id] }, req.query),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
