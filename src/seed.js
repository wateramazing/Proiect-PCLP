const fs = require('node:fs');
const path = require('node:path');
const { initDb } = require('./db');

const DUMMYJSON_API_URL = 'https://dummyjson.com/products?limit=0';
const SNAPSHOT_PATH = path.resolve(process.cwd(), 'date', 'dummyjson_snapshot.json');

/**
 * Curs de schimb fix documentat pentru conversia preturilor demo din DummyJSON (USD -> RON).
 * 1 USD = 4.6 RON (rotunjit curat la cel mai apropiat numar intreg).
 */
const USD_TO_RON_RATE = 4.6;
const PRODUCTS_PER_STORE = 30;

const CATEGORIES = [
  { slug: 'haine', name: 'Haine si incaltaminte', type: 'products' },
  { slug: 'tehnologie', name: 'Tehnologie', type: 'products' },
  { slug: 'cosmetice', name: 'Cosmetice si ingrijire', type: 'products' },
  { slug: 'mancare', name: 'Mancare', type: 'food' },
];

const STORES = [
  // Haine si incaltaminte (6 magazine)
  { categorySlug: 'haine', slug: 'zara', name: 'Zara', officialUrl: 'https://www.zara.com/ro/' },
  { categorySlug: 'haine', slug: 'hm', name: 'H&M', officialUrl: 'https://www2.hm.com/ro_ro/index.html' },
  { categorySlug: 'haine', slug: 'pull-and-bear', name: 'Pull&Bear', officialUrl: 'https://www.pullandbear.com/ro/' },
  { categorySlug: 'haine', slug: 'bershka', name: 'Bershka', officialUrl: 'https://www.bershka.com/ro/' },
  { categorySlug: 'haine', slug: 'nike', name: 'Nike', officialUrl: 'https://www.nike.com/ro/' },
  { categorySlug: 'haine', slug: 'adidas', name: 'Adidas', officialUrl: 'https://www.adidas.ro/' },

  // Tehnologie (4 magazine)
  { categorySlug: 'tehnologie', slug: 'istyle', name: 'iStyle', officialUrl: 'https://istyle.ro/' },
  { categorySlug: 'tehnologie', slug: 'altex', name: 'Altex', officialUrl: 'https://altex.ro/' },
  { categorySlug: 'tehnologie', slug: 'media-galaxy', name: 'Media Galaxy', officialUrl: 'https://mediagalaxy.ro/' },
  { categorySlug: 'tehnologie', slug: 'samsung', name: 'Samsung', officialUrl: 'https://www.samsung.com/ro/' },

  // Cosmetice si ingrijire (3 magazine)
  { categorySlug: 'cosmetice', slug: 'sephora', name: 'Sephora', officialUrl: 'https://www.sephora.ro/' },
  { categorySlug: 'cosmetice', slug: 'douglas', name: 'Douglas', officialUrl: 'https://www.douglas.ro/' },
  { categorySlug: 'cosmetice', slug: 'dm', name: 'DM', officialUrl: 'https://www.dm.ro/' },

  // Mancare (5 magazine)
  { categorySlug: 'mancare', slug: 'mcdonalds', name: "McDonald's", officialUrl: 'https://www.mcdonalds.ro/' },
  { categorySlug: 'mancare', slug: 'kfc', name: 'KFC', officialUrl: 'https://www.kfc.ro/' },
  { categorySlug: 'mancare', slug: 'burger-king', name: 'Burger King', officialUrl: 'https://www.burgerking.ro/' },
  { categorySlug: 'mancare', slug: 'taco-bell', name: 'Taco Bell', officialUrl: 'https://www.taco-bell.ro/' },
  { categorySlug: 'mancare', slug: 'subway', name: 'Subway', officialUrl: 'https://www.subway.com/ro-RO' },
];

const DUMMY_CATEGORY_MAP = {
  // Haine si incaltaminte
  'mens-shirts': { appCategory: 'haine', subcategory: 'tricouri', gender: 'barbati' },
  'mens-shoes': { appCategory: 'haine', subcategory: 'incaltaminte', gender: 'barbati' },
  'mens-watches': { appCategory: 'haine', subcategory: 'accesorii', gender: 'barbati' },
  tops: { appCategory: 'haine', subcategory: 'tricouri', gender: 'femei' },
  'womens-dresses': { appCategory: 'haine', subcategory: 'rochii', gender: 'femei' },
  'womens-shoes': { appCategory: 'haine', subcategory: 'incaltaminte', gender: 'femei' },
  'womens-bags': { appCategory: 'haine', subcategory: 'accesorii', gender: 'femei' },
  'womens-jewellery': { appCategory: 'haine', subcategory: 'accesorii', gender: 'femei' },
  'womens-watches': { appCategory: 'haine', subcategory: 'accesorii', gender: 'femei' },
  sunglasses: { appCategory: 'haine', subcategory: 'accesorii', gender: 'unisex' },

  // Tehnologie
  smartphones: { appCategory: 'tehnologie', subcategory: 'telefoane', gender: null },
  laptops: { appCategory: 'tehnologie', subcategory: 'laptopuri', gender: null },
  tablets: { appCategory: 'tehnologie', subcategory: 'tablete', gender: null },
  'mobile-accessories': { appCategory: 'tehnologie', subcategory: 'accesorii', gender: null },

  // Cosmetice si ingrijire
  beauty: { appCategory: 'cosmetice', subcategory: 'machiaj', gender: null },
  fragrances: { appCategory: 'cosmetice', subcategory: 'parfumuri', gender: null },
  'skin-care': { appCategory: 'cosmetice', subcategory: 'skincare', gender: null },
};

const VARIANT_SUFFIXES = {
  haine: ['Editie Sezon', 'Colectie Capsule', 'Regular Fit', 'Limited Drop'],
  tehnologie: ['Editie Plus', 'Pachet Accesorii', 'Varianta Pro', 'Stoc Promo'],
  cosmetice: ['50 ml', '100 ml', 'Travel Size', 'Set Cadou'],
};

const DISCOUNT_LADDER = [15, 20, 25, 30, 35, 40, 50, 22, 28, 32, 45, 55];

function futureDateIso(daysFromNow) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

function buildFoodOffersByStore() {
  return {
    mcdonalds: [
      {
        title: '1+1 Big Mac Sandvis',
        description: 'Cumperi un Big Mac si primesti inca unul gratuit in aplicatie.',
        offer_type: '1+1',
        price: 19,
        discount_percent: 50,
        expires_at: futureDateIso(10),
      },
      {
        title: 'Combo McMenu + Cartofi Mari',
        description: 'McChicken Meniu mediu cu upgrade la cartofi mari si bautura racoritoare.',
        offer_type: 'Combo',
        price: 29,
        discount_percent: 25,
        expires_at: futureDateIso(14),
      },
      {
        title: 'Meniu Smart Sub 25 RON',
        description: 'Double Cheeseburger, cartofi mici si bautura 0.25L.',
        offer_type: 'Promotie',
        price: 21,
        discount_percent: 20,
        expires_at: futureDateIso(21),
      },
      {
        title: 'Voucher -30% Comanda McCafe',
        description: 'Reducere la orice cafea sau desert McCafe intre orele 08:00 si 12:00.',
        offer_type: 'Voucher',
        price: null,
        discount_percent: 30,
        expires_at: futureDateIso(18),
      },
      {
        title: '6 McNuggets + Sos Gratuit',
        description: 'Cutie de 6 McNuggets la pret redus cu un sos la alegere inclus.',
        offer_type: 'Promotie',
        price: 17,
        discount_percent: 22,
        expires_at: futureDateIso(7),
      },
      {
        title: '1+1 McFlurry Oreo',
        description: 'Doua portii McFlurry Oreo la pretul uneia singure.',
        offer_type: '1+1',
        price: 14,
        discount_percent: 50,
        expires_at: futureDateIso(12),
      },
      {
        title: 'Combo Family Box 20 Nuggets',
        description: '20 McNuggets, 2 portii cartofi medii si 2 sosuri.',
        offer_type: 'Combo',
        price: 49,
        discount_percent: 28,
        expires_at: futureDateIso(25),
      },
    ],
    kfc: [
      {
        title: '1+1 Twister Clasic',
        description: 'Doi Twisteri clasici cu Crispy Strips la pret de unul.',
        offer_type: '1+1',
        price: 22,
        discount_percent: 50,
        expires_at: futureDateIso(9),
      },
      {
        title: 'Combo Smart Bucket pentru 2',
        description: '4 Hot Wings, 4 Crispy Strips, 2 portii cartofi si 2 sosuri.',
        offer_type: 'Combo',
        price: 46,
        discount_percent: 30,
        expires_at: futureDateIso(16),
      },
      {
        title: 'Box 5 Hot Wings + Cartofi',
        description: 'Cutie rapida cu 5 aripioare picante si cartofi medii.',
        offer_type: 'Promotie',
        price: 23,
        discount_percent: 20,
        expires_at: futureDateIso(11),
      },
      {
        title: 'Voucher -25% la Zinger Menu',
        description: 'Valabil o data per comanda la casa sau kiosk.',
        offer_type: 'Voucher',
        price: null,
        discount_percent: 25,
        expires_at: futureDateIso(20),
      },
      {
        title: 'Combo Booster + Bautura',
        description: 'Fillet Booster sau Spicy Booster cu racoritoare 0.4L.',
        offer_type: 'Combo',
        price: 16,
        discount_percent: 18,
        expires_at: futureDateIso(15),
      },
      {
        title: 'Voucher -10 RON la Bucket',
        description: 'Reducere directa de 10 RON la orice bucket de minim 59 RON.',
        offer_type: 'Voucher',
        price: 49,
        discount_percent: 17,
        expires_at: futureDateIso(28),
      },
      {
        title: '3 Crispy Strips + Sos Usturoi',
        description: 'Gustare crocanta la pret promotional.',
        offer_type: 'Promotie',
        price: 18,
        discount_percent: 25,
        expires_at: futureDateIso(8),
      },
    ],
    'burger-king': [
      {
        title: '1+1 Whopper Jr.',
        description: 'Doua burgeri Whopper Jr. la gratar la pretul unuia.',
        offer_type: '1+1',
        price: 18,
        discount_percent: 50,
        expires_at: futureDateIso(13),
      },
      {
        title: 'Combo King Deal Whopper',
        description: 'Whopper clasic, cartofi medii si bautura cu refill.',
        offer_type: 'Combo',
        price: 32,
        discount_percent: 26,
        expires_at: futureDateIso(19),
      },
      {
        title: 'Big King + Inele de Ceapa',
        description: 'Big King insotit de o portie medie de onion rings.',
        offer_type: 'Promotie',
        price: 24,
        discount_percent: 23,
        expires_at: futureDateIso(6),
      },
      {
        title: 'Voucher -35% la Crispy Chicken',
        description: 'Reducere la burgerul Crispy Chicken comandat la kiosk.',
        offer_type: 'Voucher',
        price: null,
        discount_percent: 35,
        expires_at: futureDateIso(22),
      },
      {
        title: 'Combo Duo Chicken & Cheese',
        description: '2 sandwich-uri, 2 portii cartofi mici si 2 bauturi.',
        offer_type: 'Combo',
        price: 44,
        discount_percent: 27,
        expires_at: futureDateIso(24),
      },
      {
        title: '1+1 Chili Cheese Nuggets (6 buc)',
        description: 'Portie dubla de Chili Cheese Nuggets la pret de una.',
        offer_type: '1+1',
        price: 16,
        discount_percent: 50,
        expires_at: futureDateIso(10),
      },
    ],
    'taco-bell': [
      {
        title: '1+1 Crunchy Taco',
        description: 'Doua Crunchy Taco cu vita sau pui la pretul unuia singur.',
        offer_type: '1+1',
        price: 14,
        discount_percent: 50,
        expires_at: futureDateIso(12),
      },
      {
        title: 'Combo Quesadilla Cravings Box',
        description: 'Chicken Quesadilla, Crunchy Taco, nachos cu sos si bautura.',
        offer_type: 'Combo',
        price: 33,
        discount_percent: 25,
        expires_at: futureDateIso(17),
      },
      {
        title: 'Burrito Supreme + Bautura',
        description: 'Burrito Supreme cu sos smantana si bautura 0.4L.',
        offer_type: 'Promotie',
        price: 24,
        discount_percent: 20,
        expires_at: futureDateIso(8),
      },
      {
        title: 'Voucher -20% la Nachos Party',
        description: 'Reducere la portia mare de Loaded Nachos de impartit.',
        offer_type: 'Voucher',
        price: null,
        discount_percent: 20,
        expires_at: futureDateIso(23),
      },
      {
        title: 'Combo Taco Duo',
        description: '2 Soft Tacos, cartofi condimentati si sos salsa.',
        offer_type: 'Combo',
        price: 22,
        discount_percent: 24,
        expires_at: futureDateIso(14),
      },
      {
        title: 'Cinnamon Twists la 8 RON',
        description: 'Desertul crocant cu scortisoara la pret special.',
        offer_type: 'Promotie',
        price: 8,
        discount_percent: 33,
        expires_at: futureDateIso(27),
      },
    ],
    subway: [
      {
        title: '1+1 Sub 15 cm Pui Teriyaki',
        description: 'Cumperi un Sub de 15 cm Pui Teriyaki si il primesti pe al doilea gratuit.',
        offer_type: '1+1',
        price: 23,
        discount_percent: 50,
        expires_at: futureDateIso(11),
      },
      {
        title: 'Combo Sub 30 cm + Cookie + Bautura',
        description: 'Italian BMT de 30 cm, un cookie proaspat si bautura 0.5L.',
        offer_type: 'Combo',
        price: 36,
        discount_percent: 22,
        expires_at: futureDateIso(19),
      },
      {
        title: 'Sub of the Day 15 cm',
        description: 'Sandvisul zilei de 15 cm la pret promotional in fiecare zi.',
        offer_type: 'Promotie',
        price: 19,
        discount_percent: 21,
        expires_at: futureDateIso(30),
      },
      {
        title: 'Voucher -25% la Salata Custom',
        description: 'Alege ingredientele preferate si beneficiaza de reducere.',
        offer_type: 'Voucher',
        price: null,
        discount_percent: 25,
        expires_at: futureDateIso(16),
      },
      {
        title: 'Combo Wrap + Chipsuri',
        description: 'Wrap cu pui crispy, legume proaspete si punga de chipsuri.',
        offer_type: 'Combo',
        price: 24,
        discount_percent: 18,
        expires_at: futureDateIso(9),
      },
      {
        title: '1+1 Cookie Ciocolata',
        description: 'Doua cookie-uri calde cu bucati de ciocolata la pret de unul.',
        offer_type: '1+1',
        price: 7,
        discount_percent: 50,
        expires_at: futureDateIso(21),
      },
    ],
  };
}

function convertUsdToRon(usdPrice) {
  return Math.max(10, Math.round(Number(usdPrice) * USD_TO_RON_RATE));
}

function computeDiscountedPrices(rawUsdPrice, rawDiscountPct, seedIndex) {
  const baseOldRon = convertUsdToRon(rawUsdPrice);
  const ladderDiscount = DISCOUNT_LADDER[seedIndex % DISCOUNT_LADDER.length];
  const blended = Math.max(
    10,
    Math.min(60, Math.round(rawDiscountPct >= 18 ? rawDiscountPct : ladderDiscount)),
  );
  const newPrice = Math.max(1, Math.round(baseOldRon * (1 - blended / 100)));
  const actualDiscount = Math.round(((baseOldRon - newPrice) / baseOldRon) * 100);

  return {
    oldPrice: baseOldRon,
    newPrice,
    discountPercent: Math.max(0, Math.min(100, actualDiscount)),
  };
}

async function loadOrFetchSnapshot({ forceRefresh = false } = {}) {
  if (!forceRefresh && fs.existsSync(SNAPSHOT_PATH)) {
    const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.products) && parsed.products.length > 0) {
      return { snapshot: parsed, sourceMode: 'local-snapshot' };
    }
  }

  console.log(`Descarc produse din ${DUMMYJSON_API_URL}...`);
  const response = await fetch(DUMMYJSON_API_URL);
  if (!response.ok) {
    throw new Error(`Cererea catre DummyJSON a esuat cu status HTTP ${response.status}`);
  }

  const payload = await response.json();
  const relevantProducts = (payload.products || [])
    .filter((item) => Boolean(DUMMY_CATEGORY_MAP[item.category]))
    .map((item) => ({
      id: item.id,
      title: item.title,
      category: item.category,
      price: item.price,
      discountPercentage: item.discountPercentage,
      thumbnail: item.thumbnail,
      images: Array.isArray(item.images) ? item.images : [],
    }));

  const snapshot = {
    source: DUMMYJSON_API_URL,
    fetchedAt: new Date().toISOString(),
    exchangeRateUsdToRon: USD_TO_RON_RATE,
    currencyTarget: 'RON',
    totalProducts: relevantProducts.length,
    products: relevantProducts,
  };

  fs.mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2), 'utf8');

  return { snapshot, sourceMode: 'fetched-and-saved' };
}

function buildProductsForStore(store, sourcePool, storeIndex) {
  if (sourcePool.length === 0) {
    throw new Error(`Nu exista produse DummyJSON pentru categoria '${store.categorySlug}'.`);
  }

  const suffixes = VARIANT_SUFFIXES[store.categorySlug] || ['Editie Speciala'];
  const usedNames = new Set();
  const rows = [];

  for (let i = 0; i < PRODUCTS_PER_STORE; i += 1) {
    const poolIndex = (i + storeIndex * 5) % sourcePool.length;
    const item = sourcePool[poolIndex];
    const meta = DUMMY_CATEGORY_MAP[item.category];
    const cycle = Math.floor(i / sourcePool.length);

    let productName = item.title;
    if (cycle > 0 || usedNames.has(productName)) {
      const suffix = suffixes[(cycle + storeIndex + i) % suffixes.length];
      productName = `${item.title} - ${suffix}`;
      let counter = 2;
      while (usedNames.has(productName)) {
        productName = `${item.title} - ${suffix} #${counter}`;
        counter += 1;
      }
    }
    usedNames.add(productName);

    const priceFactor = 1 + cycle * 0.12 + (storeIndex % 3) * 0.03;
    const { oldPrice, newPrice, discountPercent } = computeDiscountedPrices(
      item.price * priceFactor,
      item.discountPercentage,
      i + storeIndex * 3,
    );

    const imageUrl = item.thumbnail || item.images[0] || null;

    rows.push({
      name: productName,
      subcategory: meta.subcategory,
      gender: meta.gender,
      image_url: imageUrl,
      old_price: oldPrice,
      new_price: newPrice,
      discount_percent: discountPercent,
      product_url: store.officialUrl,
      is_demo: 1,
    });
  }

  return rows;
}

async function seedDatabase(options = {}) {
  const { snapshot, sourceMode } = await loadOrFetchSnapshot(options);
  const db = initDb(options.dbPath);

  const groupedByCategory = {
    haine: [],
    tehnologie: [],
    cosmetice: [],
  };

  for (const product of snapshot.products) {
    const mapping = DUMMY_CATEGORY_MAP[product.category];
    if (mapping && groupedByCategory[mapping.appCategory]) {
      groupedByCategory[mapping.appCategory].push(product);
    }
  }

  const upsertCategory = db.prepare(`
    INSERT INTO categories (slug, name, type)
    VALUES (?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name,
      type = excluded.type
  `);

  const selectCategoryId = db.prepare('SELECT id FROM categories WHERE slug = ?');

  const upsertStore = db.prepare(`
    INSERT INTO stores (category_id, slug, name, official_url)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      category_id = excluded.category_id,
      name = excluded.name,
      official_url = excluded.official_url
  `);

  const selectStoreId = db.prepare('SELECT id FROM stores WHERE slug = ?');

  const findProductByStoreAndName = db.prepare(`
    SELECT id FROM products WHERE store_id = ? AND name = ?
  `);

  const insertProduct = db.prepare(`
    INSERT INTO products (
      store_id, name, subcategory, gender, image_url,
      old_price, new_price, discount_percent, product_url, is_demo
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateProduct = db.prepare(`
    UPDATE products
    SET subcategory = ?, gender = ?, image_url = ?,
        old_price = ?, new_price = ?, discount_percent = ?,
        product_url = ?, is_demo = ?
    WHERE id = ?
  `);

  const findOfferByStoreAndTitle = db.prepare(`
    SELECT id FROM food_offers WHERE store_id = ? AND title = ?
  `);

  const insertOffer = db.prepare(`
    INSERT INTO food_offers (
      store_id, title, description, offer_type,
      price, discount_percent, expires_at, offer_url, is_demo
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateOffer = db.prepare(`
    UPDATE food_offers
    SET description = ?, offer_type = ?, price = ?,
        discount_percent = ?, expires_at = ?, offer_url = ?, is_demo = ?
    WHERE id = ?
  `);

  const foodOffersMap = buildFoodOffersByStore();

  let insertedProducts = 0;
  let updatedProducts = 0;
  let insertedOffers = 0;
  let updatedOffers = 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    const categoryIdBySlug = new Map();
    for (const category of CATEGORIES) {
      upsertCategory.run(category.slug, category.name, category.type);
      const row = selectCategoryId.get(category.slug);
      categoryIdBySlug.set(category.slug, row.id);
    }

    const storeIndexByCategory = new Map();

    for (const store of STORES) {
      const categoryId = categoryIdBySlug.get(store.categorySlug);
      upsertStore.run(categoryId, store.slug, store.name, store.officialUrl);
      const storeRow = selectStoreId.get(store.slug);
      const storeId = storeRow.id;

      if (store.categorySlug === 'mancare') {
        const offers = foodOffersMap[store.slug] || [];
        for (const offer of offers) {
          const existing = findOfferByStoreAndTitle.get(storeId, offer.title);
          if (existing) {
            updateOffer.run(
              offer.description,
              offer.offer_type,
              offer.price,
              offer.discount_percent,
              offer.expires_at,
              store.officialUrl,
              1,
              existing.id,
            );
            updatedOffers += 1;
          } else {
            insertOffer.run(
              storeId,
              offer.title,
              offer.description,
              offer.offer_type,
              offer.price,
              offer.discount_percent,
              offer.expires_at,
              store.officialUrl,
              1,
            );
            insertedOffers += 1;
          }
        }
      } else {
        const localIndex = storeIndexByCategory.get(store.categorySlug) || 0;
        storeIndexByCategory.set(store.categorySlug, localIndex + 1);

        const pool = groupedByCategory[store.categorySlug] || [];
        const products = buildProductsForStore(store, pool, localIndex);

        for (const product of products) {
          const existing = findProductByStoreAndName.get(storeId, product.name);
          if (existing) {
            updateProduct.run(
              product.subcategory,
              product.gender,
              product.image_url,
              product.old_price,
              product.new_price,
              product.discount_percent,
              product.product_url,
              product.is_demo,
              existing.id,
            );
            updatedProducts += 1;
          } else {
            insertProduct.run(
              storeId,
              product.name,
              product.subcategory,
              product.gender,
              product.image_url,
              product.old_price,
              product.new_price,
              product.discount_percent,
              product.product_url,
              product.is_demo,
            );
            insertedProducts += 1;
          }
        }
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const counts = {
    categories: db.prepare('SELECT COUNT(*) AS count FROM categories').get().count,
    stores: db.prepare('SELECT COUNT(*) AS count FROM stores').get().count,
    products: db.prepare('SELECT COUNT(*) AS count FROM products').get().count,
    food_offers: db.prepare('SELECT COUNT(*) AS count FROM food_offers').get().count,
  };

  console.log('Seed finalizat cu succes.');
  console.log(`Sursa DummyJSON: ${sourceMode} (${SNAPSHOT_PATH})`);
  console.log(`Curs fix: 1 USD = ${USD_TO_RON_RATE} RON`);
  console.log(
    `Produse: +${insertedProducts} inserate, ${updatedProducts} actualizate | Oferte mancare: +${insertedOffers} inserate, ${updatedOffers} actualizate`,
  );
  console.log(
    `Total in baza de date -> categorii: ${counts.categories}, magazine: ${counts.stores}, produse: ${counts.products}, oferte_mancare: ${counts.food_offers}`,
  );

  return counts;
}

if (require.main === module) {
  const forceRefresh = process.argv.includes('--refresh');
  seedDatabase({ forceRefresh }).catch((err) => {
    console.error('Eroare la rularea scriptului de seed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  seedDatabase,
  USD_TO_RON_RATE,
  SNAPSHOT_PATH,
};
