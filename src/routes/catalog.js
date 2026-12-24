const express = require('express');
const { getDb } = require('../db');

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
  discount_desc: 'discount_percent DESC, new_price ASC, LOWER(name) ASC',
  price_asc: 'new_price ASC, discount_percent DESC, LOWER(name) ASC',
  price_desc: 'new_price DESC, discount_percent DESC, LOWER(name) ASC',
  name_asc: 'LOWER(name) ASC',
};

const FOOD_SORT_CLAUSES = {
  expires_asc: 'expires_at IS NULL ASC, expires_at ASC, id ASC',
  price_asc: 'price IS NULL ASC, price ASC, expires_at IS NULL ASC, expires_at ASC',
  newest: 'created_at DESC, id DESC',
};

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
router.get('/stores', (req, res, next) => {
  try {
    const db = getDb();
    const categoryParam = normalizeFilterValue(req.query.category);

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
          error: 'Categoria specificata este invalida sau nu exista.',
        });
      }

      whereClause = 'WHERE s.category_id = ?';
      params.push(categoryRow.id);
    }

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
              SELECT COUNT(*) FROM food_offers fo WHERE fo.store_id = s.id
            )
            ELSE (
              SELECT COUNT(*) FROM products p WHERE p.store_id = s.id
            )
          END AS items_count
        FROM stores s
        JOIN categories c ON c.id = s.category_id
        ${whereClause}
        ORDER BY c.id ASC, s.id ASC
      `)
      .all(...params);

    res.json({ stores, total: stores.length });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/stores/:slug/items
 * Returneaza informatiile magazinului, categoria, produsele/ofertele filtrate si metadate pentru filtre.
 */
router.get('/stores/:slug/items', (req, res, next) => {
  try {
    const db = getDb();
    const slug = normalizeFilterValue(req.params.slug);

    const storeRow = db
      .prepare(`
        SELECT
          s.id,
          s.slug,
          s.name,
          s.official_url,
          s.category_id,
          c.slug AS category_slug,
          c.name AS category_name,
          c.type AS category_type
        FROM stores s
        JOIN categories c ON c.id = s.category_id
        WHERE LOWER(s.slug) = LOWER(?)
      `)
      .get(slug);

    if (!storeRow) {
      return res.status(404).json({ error: 'Magazinul nu a fost gasit.' });
    }

    const store = {
      id: storeRow.id,
      slug: storeRow.slug,
      name: storeRow.name,
      official_url: storeRow.official_url,
      category_id: storeRow.category_id,
    };

    const category = {
      id: storeRow.category_id,
      slug: storeRow.category_slug,
      name: storeRow.category_name,
      type: storeRow.category_type,
    };

    if (category.type === 'food') {
      const conditions = ['store_id = ?'];
      const params = [store.id];

      const q = normalizeFilterValue(req.query.q);
      if (q !== '') {
        const pattern = `%${q.toLowerCase()}%`;
        conditions.push("(LOWER(title) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ?)");
        params.push(pattern, pattern);
      }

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
            is_demo,
            created_at
          FROM food_offers
          WHERE ${conditions.join(' AND ')}
          ORDER BY ${orderBy}
        `)
        .all(...params);

      const distinctOfferTypes = db
        .prepare(`
          SELECT DISTINCT offer_type
          FROM food_offers
          WHERE store_id = ? AND offer_type IS NOT NULL AND TRIM(offer_type) != ''
          ORDER BY offer_type ASC
        `)
        .all(store.id)
        .map((row) => row.offer_type);

      const hasSub25 = db
        .prepare(`
          SELECT 1 AS found
          FROM food_offers
          WHERE store_id = ? AND (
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
    const conditions = ['store_id = ?'];
    const params = [store.id];

    const q = normalizeFilterValue(req.query.q);
    if (q !== '') {
      conditions.push('LOWER(name) LIKE ?');
      params.push(`%${q.toLowerCase()}%`);
    }

    const subcategory = normalizeFilterValue(req.query.subcategory);
    if (!isAllValue(subcategory)) {
      conditions.push('LOWER(subcategory) = LOWER(?)');
      params.push(subcategory);
    }

    const gender = normalizeFilterValue(req.query.gender);
    if (!isAllValue(gender)) {
      conditions.push('LOWER(gender) = LOWER(?)');
      params.push(gender);
    }

    const minPrice = parseNonNegativeNumber(req.query.minPrice);
    if (minPrice !== null) {
      conditions.push('new_price >= ?');
      params.push(minPrice);
    }

    const maxPrice = parseNonNegativeNumber(req.query.maxPrice);
    if (maxPrice !== null) {
      conditions.push('new_price <= ?');
      params.push(maxPrice);
    }

    const minDiscount = parseNonNegativeNumber(req.query.minDiscount);
    if (minDiscount !== null) {
      conditions.push('discount_percent >= ?');
      params.push(Math.min(100, minDiscount));
    }

    const sortParam = normalizeFilterValue(req.query.sort).toLowerCase();
    const orderBy = PRODUCT_SORT_CLAUSES[sortParam] || PRODUCT_SORT_CLAUSES.discount_desc;

    const items = db
      .prepare(`
        SELECT
          id,
          store_id,
          name,
          subcategory,
          gender,
          image_url,
          old_price,
          new_price,
          discount_percent,
          product_url,
          is_demo,
          created_at
        FROM products
        WHERE ${conditions.join(' AND ')}
        ORDER BY ${orderBy}
      `)
      .all(...params);

    const subcategories = db
      .prepare(`
        SELECT DISTINCT subcategory
        FROM products
        WHERE store_id = ? AND subcategory IS NOT NULL AND TRIM(subcategory) != ''
        ORDER BY subcategory ASC
      `)
      .all(store.id)
      .map((row) => row.subcategory);

    const genders = db
      .prepare(`
        SELECT DISTINCT gender
        FROM products
        WHERE store_id = ? AND gender IS NOT NULL AND TRIM(gender) != ''
        ORDER BY gender ASC
      `)
      .all(store.id)
      .map((row) => row.gender);

    return res.json({
      store,
      category,
      type: 'products',
      items,
      total: items.length,
      filters: {
        subcategories,
        genders,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
