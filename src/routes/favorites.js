const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const VALID_ITEM_TYPES = new Set(['product', 'food_offer']);

function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const num = Number(trimmed);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  }
  return null;
}

function normalizeItemType(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return VALID_ITEM_TYPES.has(normalized) ? normalized : null;
}

function getFavoriteStoresForUser(db, userId) {
  const rows = db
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
        fs.created_at AS favorited_at
      FROM favorite_stores fs
      JOIN stores s ON s.id = fs.store_id
      JOIN categories c ON c.id = s.category_id
      WHERE fs.user_id = ?
      ORDER BY fs.created_at DESC, s.name ASC
    `)
    .all(userId);

  return rows.map((row) => ({
    ...row,
    is_favorite: true,
  }));
}

// Toate rutele /api/favorites/* necesita autentificare
router.use(requireAuth);

/**
 * GET /api/favorites/stores
 * Listeaza magazinele favorite ale utilizatorului curent.
 */
router.get('/stores', (req, res, next) => {
  try {
    const db = getDb();
    const stores = getFavoriteStoresForUser(db, req.user.id);
    return res.json({ stores, total: stores.length });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/favorites/stores
 * Adauga un magazin in lista de favorite (idempotent).
 */
router.post('/stores', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const storeId = parsePositiveInt(body.storeId);

    if (!storeId) {
      return res.status(400).json({ error: 'ID-ul magazinului este invalid.' });
    }

    const db = getDb();
    const storeExists = db
      .prepare('SELECT id FROM stores WHERE id = ?')
      .get(storeId);

    if (!storeExists) {
      return res.status(404).json({ error: 'Magazinul nu a fost găsit.' });
    }

    const existing = db
      .prepare('SELECT store_id FROM favorite_stores WHERE user_id = ? AND store_id = ?')
      .get(req.user.id, storeId);

    if (existing) {
      const stores = getFavoriteStoresForUser(db, req.user.id);
      return res.status(200).json({
        message: 'Magazinul este deja în favorite.',
        alreadyFavorite: true,
        storeId,
        stores,
        total: stores.length,
      });
    }

    db.prepare('INSERT INTO favorite_stores (user_id, store_id) VALUES (?, ?)').run(
      req.user.id,
      storeId,
    );

    const stores = getFavoriteStoresForUser(db, req.user.id);
    return res.status(201).json({
      message: 'Magazinul a fost adăugat la favorite.',
      alreadyFavorite: false,
      storeId,
      stores,
      total: stores.length,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/favorites/stores/:storeId
 * Sterge un magazin din lista de favorite.
 */
router.delete('/stores/:storeId', (req, res, next) => {
  try {
    const storeId = parsePositiveInt(req.params.storeId);
    if (!storeId) {
      return res.status(400).json({ error: 'ID-ul magazinului este invalid.' });
    }

    const db = getDb();
    const result = db
      .prepare('DELETE FROM favorite_stores WHERE user_id = ? AND store_id = ?')
      .run(req.user.id, storeId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Magazinul nu se află în lista de favorite.' });
    }

    const stores = getFavoriteStoresForUser(db, req.user.id);
    return res.status(200).json({
      message: 'Magazinul a fost șters din favorite.',
      storeId,
      stores,
      total: stores.length,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/favorites/items
 * Listeaza produsele si ofertele de mancare salvate cu inimioara.
 */
router.get('/items', (req, res, next) => {
  try {
    const db = getDb();

    const productRows = db
      .prepare(`
        SELECT
          fi.id AS favorite_id,
          fi.created_at AS favorited_at,
          p.id,
          p.store_id,
          p.name,
          p.subcategory,
          p.gender,
          p.image_url,
          p.old_price,
          p.new_price,
          p.discount_percent,
          p.product_url,
          p.is_demo,
          p.expired_at,
          p.created_at,
          s.name AS store_name,
          s.slug AS store_slug,
          s.official_url,
          c.slug AS category_slug,
          c.name AS category_name,
          c.type AS category_type
        FROM favorite_items fi
        JOIN products p ON p.id = fi.product_id
        JOIN stores s ON s.id = p.store_id
        JOIN categories c ON c.id = s.category_id
        WHERE fi.user_id = ? AND fi.item_type = 'product'
        ORDER BY fi.created_at DESC, fi.id DESC
      `)
      .all(req.user.id);

    const foodOfferRows = db
      .prepare(`
        SELECT
          fi.id AS favorite_id,
          fi.created_at AS favorited_at,
          fo.id,
          fo.store_id,
          fo.title,
          fo.description,
          fo.offer_type,
          fo.price,
          fo.discount_percent,
          fo.expires_at,
          fo.offer_url,
          fo.old_price,
          fo.image_url,
          fo.is_demo,
          fo.expired_at,
          fo.created_at,
          s.name AS store_name,
          s.slug AS store_slug,
          s.official_url,
          c.slug AS category_slug,
          c.name AS category_name,
          c.type AS category_type
        FROM favorite_items fi
        JOIN food_offers fo ON fo.id = fi.food_offer_id
        JOIN stores s ON s.id = fo.store_id
        JOIN categories c ON c.id = s.category_id
        WHERE fi.user_id = ? AND fi.item_type = 'food_offer'
        ORDER BY fi.created_at DESC, fi.id DESC
      `)
      .all(req.user.id);

    const products = productRows.map((row) => ({
      ...row,
      item_type: 'product',
      is_favorite: true,
    }));

    const foodOffers = foodOfferRows.map((row) => ({
      ...row,
      item_type: 'food_offer',
      is_favorite: true,
    }));

    return res.json({
      products,
      foodOffers,
      total: products.length + foodOffers.length,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/favorites/items
 * Adauga un produs ('product') sau o oferta de mancare ('food_offer') la favorite (idempotent).
 */
router.post('/items', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const itemType = normalizeItemType(body.itemType);
    const itemId = parsePositiveInt(body.itemId);

    if (!itemType) {
      return res.status(400).json({
        error: "Tipul elementului este invalid. Valori acceptate: 'product' sau 'food_offer'.",
      });
    }

    if (!itemId) {
      return res.status(400).json({ error: 'ID-ul elementului este invalid.' });
    }

    const db = getDb();

    if (itemType === 'product') {
      const exists = db.prepare('SELECT id FROM products WHERE id = ? AND expired_at IS NULL').get(itemId);
      if (!exists) {
        return res.status(404).json({ error: 'Produsul nu a fost găsit.' });
      }

      const existing = db
        .prepare(
          "SELECT id FROM favorite_items WHERE user_id = ? AND item_type = 'product' AND product_id = ?",
        )
        .get(req.user.id, itemId);

      if (existing) {
        return res.status(200).json({
          message: 'Produsul este deja în favorite.',
          alreadyFavorite: true,
          id: existing.id,
          itemType,
          itemId,
        });
      }

      const insertResult = db
        .prepare(
          "INSERT INTO favorite_items (user_id, item_type, product_id, food_offer_id) VALUES (?, 'product', ?, NULL)",
        )
        .run(req.user.id, itemId);

      return res.status(201).json({
        message: 'Produsul a fost adăugat la favorite.',
        alreadyFavorite: false,
        id: Number(insertResult.lastInsertRowid),
        itemType,
        itemId,
      });
    }

    // itemType === 'food_offer'
    const exists = db.prepare('SELECT id FROM food_offers WHERE id = ? AND expired_at IS NULL').get(itemId);
    if (!exists) {
      return res.status(404).json({ error: 'Oferta de mâncare nu a fost găsită.' });
    }

    const existing = db
      .prepare(
        "SELECT id FROM favorite_items WHERE user_id = ? AND item_type = 'food_offer' AND food_offer_id = ?",
      )
      .get(req.user.id, itemId);

    if (existing) {
      return res.status(200).json({
        message: 'Oferta de mâncare este deja în favorite.',
        alreadyFavorite: true,
        id: existing.id,
        itemType,
        itemId,
      });
    }

    const insertResult = db
      .prepare(
        "INSERT INTO favorite_items (user_id, item_type, product_id, food_offer_id) VALUES (?, 'food_offer', NULL, ?)",
      )
      .run(req.user.id, itemId);

    return res.status(201).json({
      message: 'Oferta de mâncare a fost adăugată la favorite.',
      alreadyFavorite: false,
      id: Number(insertResult.lastInsertRowid),
      itemType,
      itemId,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/favorites/items/:itemType/:itemId
 * Scoate un produs sau o oferta de mancare din favorite.
 */
router.delete('/items/:itemType/:itemId', (req, res, next) => {
  try {
    const itemType = normalizeItemType(req.params.itemType);
    const itemId = parsePositiveInt(req.params.itemId);

    if (!itemType) {
      return res.status(400).json({
        error: "Tipul elementului este invalid. Valori acceptate: 'product' sau 'food_offer'.",
      });
    }

    if (!itemId) {
      return res.status(400).json({ error: 'ID-ul elementului este invalid.' });
    }

    const db = getDb();
    let result;
    if (itemType === 'product') {
      result = db
        .prepare(
          "DELETE FROM favorite_items WHERE user_id = ? AND item_type = 'product' AND product_id = ?",
        )
        .run(req.user.id, itemId);
    } else {
      result = db
        .prepare(
          "DELETE FROM favorite_items WHERE user_id = ? AND item_type = 'food_offer' AND food_offer_id = ?",
        )
        .run(req.user.id, itemId);
    }

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Elementul nu se află în lista de favorite.' });
    }

    return res.status(200).json({
      message: 'Elementul a fost șters din favorite.',
      itemType,
      itemId,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
