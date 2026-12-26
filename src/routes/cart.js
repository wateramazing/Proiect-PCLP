const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const MAX_QUANTITY = 99;

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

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

function parseQuantity(value, { allowZero = false } = {}) {
  let num = null;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      return null;
    }
    num = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      return null;
    }
    num = Number(trimmed);
    if (!Number.isSafeInteger(num)) {
      return null;
    }
  } else {
    return null;
  }

  const min = allowZero ? 0 : 1;
  if (num < min || num > MAX_QUANTITY) {
    return null;
  }
  return num;
}

function getCartWithSummary(db, userId) {
  const rows = db
    .prepare(`
      SELECT
        ci.id,
        ci.item_type,
        ci.product_id,
        ci.food_offer_id,
        ci.quantity,
        ci.created_at,
        p.name AS product_name,
        p.subcategory,
        p.gender,
        p.image_url,
        p.old_price,
        p.new_price,
        p.discount_percent AS product_discount_percent,
        p.product_url,
        COALESCE(p.expired_at, fo.expired_at) AS expired_at,
        fo.title AS offer_title,
        fo.description AS offer_description,
        fo.offer_type,
        fo.price AS offer_price,
        fo.discount_percent AS offer_discount_percent,
        fo.expires_at,
        fo.offer_url,
        s.id AS store_id,
        s.name AS store_name,
        s.slug AS store_slug,
        s.official_url,
        c.slug AS category_slug,
        c.name AS category_name
      FROM cart_items ci
      LEFT JOIN products p ON ci.item_type = 'product' AND p.id = ci.product_id
      LEFT JOIN food_offers fo ON ci.item_type = 'food_offer' AND fo.id = ci.food_offer_id
      LEFT JOIN stores s ON s.id = COALESCE(p.store_id, fo.store_id)
      LEFT JOIN categories c ON c.id = s.category_id
      WHERE ci.user_id = ?
      ORDER BY ci.created_at DESC, ci.id DESC
    `)
    .all(userId);

  let totalQuantity = 0;
  let totalOriginalPrice = 0;
  let totalPrice = 0;
  let totalSavings = 0;

  const items = rows.map((row) => {
    const quantity = Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : 0;
    // ofertele expirate raman in lista, dar nu mai intra in total
    const countedQuantity = row.expired_at ? 0 : quantity;
    totalQuantity += countedQuantity;

    if (row.item_type === 'food_offer') {
      const parsedOfferPrice =
        row.offer_price !== null && row.offer_price !== undefined ? Number(row.offer_price) : 0;
      const safePrice = Number.isFinite(parsedOfferPrice) && parsedOfferPrice >= 0 ? parsedOfferPrice : 0;
      const lineTotal = round2(safePrice * quantity);

      totalOriginalPrice += safePrice * countedQuantity;
      totalPrice += safePrice * countedQuantity;

      return {
        id: row.id,
        item_type: 'food_offer',
        product_id: null,
        food_offer_id: row.food_offer_id,
        quantity,
        expired_at: row.expired_at,
        name: row.offer_title,
        description: row.offer_description,
        offer_type: row.offer_type,
        expires_at: row.expires_at,
        old_price: round2(safePrice),
        new_price: round2(safePrice),
        discount_percent: row.offer_discount_percent,
        product_url: row.offer_url || row.official_url || null,
        store_id: row.store_id,
        store_name: row.store_name,
        store_slug: row.store_slug,
        official_url: row.official_url,
        category_slug: row.category_slug,
        category_name: row.category_name,
        line_original_total: lineTotal,
        line_total: lineTotal,
        line_savings: 0,
        created_at: row.created_at,
      };
    }

    const parsedOldPrice = Number(row.old_price);
    const parsedNewPrice = Number(row.new_price);
    const oldPrice = Number.isFinite(parsedOldPrice) && parsedOldPrice >= 0 ? parsedOldPrice : 0;
    const newPrice = Number.isFinite(parsedNewPrice) && parsedNewPrice >= 0 ? parsedNewPrice : 0;
    const unitSavings = Math.max(0, oldPrice - newPrice);

    const lineOriginalTotal = oldPrice * quantity;
    const lineTotal = newPrice * quantity;
    const lineSavings = unitSavings * quantity;

    totalOriginalPrice += oldPrice * countedQuantity;
    totalPrice += newPrice * countedQuantity;
    totalSavings += unitSavings * countedQuantity;

    return {
      id: row.id,
      item_type: 'product',
      product_id: row.product_id,
      food_offer_id: null,
      quantity,
      expired_at: row.expired_at,
      name: row.product_name,
      subcategory: row.subcategory,
      gender: row.gender,
      image_url: row.image_url,
      old_price: round2(oldPrice),
      new_price: round2(newPrice),
      discount_percent: row.product_discount_percent,
      product_url: row.product_url || row.official_url || null,
      store_id: row.store_id,
      store_name: row.store_name,
      store_slug: row.store_slug,
      official_url: row.official_url,
      category_slug: row.category_slug,
      category_name: row.category_name,
      line_original_total: round2(lineOriginalTotal),
      line_total: round2(lineTotal),
      line_savings: round2(lineSavings),
      created_at: row.created_at,
    };
  });

  return {
    items,
    summary: {
      itemCount: items.length,
      totalQuantity,
      totalOriginalPrice: round2(totalOriginalPrice),
      totalPrice: round2(totalPrice),
      totalSavings: round2(totalSavings),
    },
  };
}

// Toate rutele /api/cart/* necesita autentificare
router.use(requireAuth);

/**
 * GET /api/cart
 * Returneaza cosul utilizatorului curent si sumarul calculat in RON.
 */
router.get('/', (req, res, next) => {
  try {
    const db = getDb();
    return res.json(getCartWithSummary(db, req.user.id));
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/cart
 * Adauga un produs in cos sau incrementeaza cantitatea (plafonata la 99).
 */
router.post('/', (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const productId = parsePositiveInt(body.productId);

    if (!productId) {
      return res.status(400).json({ error: 'ID-ul produsului este invalid.' });
    }

    const quantity =
      body.quantity === undefined || body.quantity === null
        ? 1
        : parseQuantity(body.quantity, { allowZero: false });

    if (quantity === null) {
      return res.status(400).json({
        error: `Cantitatea trebuie să fie un număr întreg între 1 și ${MAX_QUANTITY}.`,
      });
    }

    const db = getDb();
    const productExists = db.prepare('SELECT id FROM products WHERE id = ? AND expired_at IS NULL').get(productId);
    if (!productExists) {
      return res.status(404).json({ error: 'Produsul nu a fost găsit.' });
    }

    const existing = db
      .prepare(
        "SELECT id, quantity FROM cart_items WHERE user_id = ? AND item_type = 'product' AND product_id = ?",
      )
      .get(req.user.id, productId);

    if (existing) {
      const updatedQuantity = Math.min(MAX_QUANTITY, existing.quantity + quantity);
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?').run(
        updatedQuantity,
        existing.id,
        req.user.id,
      );

      return res.status(200).json({
        message: 'Cantitatea produsului din coș a fost actualizată.',
        ...getCartWithSummary(db, req.user.id),
      });
    }

    db.prepare(
      "INSERT INTO cart_items (user_id, item_type, product_id, food_offer_id, quantity) VALUES (?, 'product', ?, NULL, ?)",
    ).run(req.user.id, productId, quantity);

    return res.status(201).json({
      message: 'Produsul a fost adăugat în coș.',
      ...getCartWithSummary(db, req.user.id),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/cart/:productId
 * Actualizeaza cantitatea unui produs din cos (0 sterge produsul).
 */
router.patch('/:productId', (req, res, next) => {
  try {
    const productId = parsePositiveInt(req.params.productId);
    if (!productId) {
      return res.status(400).json({ error: 'ID-ul produsului este invalid.' });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const quantity = parseQuantity(body.quantity, { allowZero: true });
    if (quantity === null) {
      return res.status(400).json({
        error: `Cantitatea trebuie să fie un număr întreg între 0 și ${MAX_QUANTITY}.`,
      });
    }

    const db = getDb();
    const existing = db
      .prepare(
        "SELECT id FROM cart_items WHERE user_id = ? AND item_type = 'product' AND product_id = ?",
      )
      .get(req.user.id, productId);

    if (!existing) {
      return res.status(404).json({ error: 'Produsul nu se află în coș.' });
    }

    if (quantity === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(
        existing.id,
        req.user.id,
      );
      return res.status(200).json({
        message: 'Produsul a fost șters din coș.',
        ...getCartWithSummary(db, req.user.id),
      });
    }

    db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ? AND user_id = ?').run(
      quantity,
      existing.id,
      req.user.id,
    );

    return res.status(200).json({
      message: 'Cantitatea produsului din coș a fost actualizată.',
      ...getCartWithSummary(db, req.user.id),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/cart/:productId
 * Sterge un produs din cos.
 */
router.delete('/:productId', (req, res, next) => {
  try {
    const productId = parsePositiveInt(req.params.productId);
    if (!productId) {
      return res.status(400).json({ error: 'ID-ul produsului este invalid.' });
    }

    const db = getDb();
    const result = db
      .prepare(
        "DELETE FROM cart_items WHERE user_id = ? AND item_type = 'product' AND product_id = ?",
      )
      .run(req.user.id, productId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Produsul nu se află în coș.' });
    }

    return res.status(200).json({
      message: 'Produsul a fost șters din coș.',
      ...getCartWithSummary(db, req.user.id),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/cart
 * Goleste tot cosul utilizatorului curent.
 */
router.delete('/', (req, res, next) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);

    return res.status(200).json({
      message: 'Coșul a fost golit.',
      ...getCartWithSummary(db, req.user.id),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
