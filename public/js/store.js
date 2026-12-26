import {
  ApiError,
  getStoreItems,
  getProducts,
  toQuery,
  addFavoriteStore,
  removeFavoriteStore,
  addFavoriteItem,
  removeFavoriteItem,
  addToCart,
} from './api.js';

const ronFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function safeHttpUrl(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

function formatRon(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '';
  }
  return `${ronFormatter.format(num)} RON`;
}

function formatDateRo(value) {
  if (!value) {
    return '';
  }
  const raw = String(value).trim();
  const isoDateMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDateMatch) {
    return `${isoDateMatch[3]}.${isoDateMatch[2]}.${isoDateMatch[1]}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const year = parsed.getFullYear();
  return `${day}.${month}.${year}`;
}

const PAGE_SIZES = [24, 48, 96];
const PAGE_SIZE_KEY = 'minimall_page_size';
const GENDER_LABELS = { femei: 'Femei', barbati: 'Bărbați', unisex: 'Unisex' };

// "2026-12-26 02:50:52" (UTC, din SQLite) -> "Actualizat azi la 04:50"
export function formatSyncedAt(value) {
  const date = new Date(`${String(value || '').replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
  const isToday = date.toDateString() === new Date().toDateString();
  const day = isToday ? 'azi' : `pe ${date.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })}`;
  return `Actualizat ${day} la ${time}`;
}

// 0 = toate pe o singura pagina. localStorage poate arunca (stocare blocata).
function readPageSize() {
  try {
    const saved = localStorage.getItem(PAGE_SIZE_KEY);
    if (saved !== null && [...PAGE_SIZES, 0].includes(Number(saved))) return Number(saved);
  } catch {
    // ramane valoarea implicita
  }
  return PAGE_SIZES[0];
}

function savePageSize(size) {
  try {
    localStorage.setItem(PAGE_SIZE_KEY, String(size));
  } catch {
    // alegerea ramane valabila doar pe pagina curenta
  }
}

function renderPager(current, pages) {
  if (pages < 2) return '';
  return `
    <nav class="pager" aria-label="Pagini de produse">
      <button type="button" class="btn" data-page="${current - 1}"${current === 1 ? ' disabled' : ''}>Anterioara</button>
      <span>Pagina ${current} din ${pages}</span>
      <button type="button" class="btn" data-page="${current + 1}"${current === pages ? ' disabled' : ''}>Următoarea</button>
    </nav>
  `;
}

function getDefaultFilters(type) {
  if (type === 'food') {
    return {
      q: '',
      offerType: 'toate',
      sort: 'expires_asc',
    };
  }
  return {
    q: '',
    subcategory: [],
    store: [],
    isNew: '',
    gender: 'toate',
    minPrice: '',
    maxPrice: '',
    minDiscount: 'toate',
    sort: 'discount_desc',
  };
}

// Filtrele stau in link (#/magazin/zara?gender=femei&page=2), ca sa ramana la refresh si la inapoi.
export function filtersFromQuery(query, type) {
  const params = new URLSearchParams(query);
  const values = getDefaultFilters(type);
  for (const key of Object.keys(values)) {
    if (!params.has(key)) continue;
    values[key] = Array.isArray(values[key]) ? params.getAll(key) : params.get(key);
  }
  return values;
}

export function filtersToQuery(values, type, page = 1) {
  const defaults = getDefaultFilters(type);
  const changed = Object.entries(values).filter(([key, value]) => String(value) !== String(defaults[key]));
  return toQuery({ ...Object.fromEntries(changed), ...(page > 1 ? { page } : {}) });
}

function countActiveFilters(values, type) {
  if (!values) {
    return 0;
  }
  let count = 0;
  if (String(values.q || '').trim() !== '') {
    count += 1;
  }
  if (type === 'food') {
    if (values.offerType && String(values.offerType).toLowerCase() !== 'toate') {
      count += 1;
    }
    if (values.sort && values.sort !== 'expires_asc') {
      count += 1;
    }
    return count;
  }

  count += (values.subcategory?.length || 0) + (values.store?.length || 0) + (values.isNew ? 1 : 0);
  if (values.gender && String(values.gender).toLowerCase() !== 'toate') {
    count += 1;
  }
  if (String(values.minPrice ?? '').trim() !== '') {
    count += 1;
  }
  if (String(values.maxPrice ?? '').trim() !== '') {
    count += 1;
  }
  if (values.minDiscount && String(values.minDiscount).toLowerCase() !== 'toate') {
    count += 1;
  }
  if (values.sort && values.sort !== 'discount_desc') {
    count += 1;
  }
  return count;
}

function renderHeartIcon(isActive) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="${isActive ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
  </svg>`;
}

function renderFilterIcon() {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <line x1="4" y1="6" x2="20" y2="6"></line>
    <line x1="7" y1="12" x2="17" y2="12"></line>
    <line x1="10" y1="18" x2="14" y2="18"></line>
  </svg>`;
}

function renderExternalIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
    <polyline points="15 3 21 3 21 9"></polyline>
    <line x1="10" y1="14" x2="21" y2="3"></line>
  </svg>`;
}

function renderItemsSkeleton(count = 8, isFood = false) {
  const cls = isFood ? 'skeleton-food-card' : 'skeleton-product-card';
  const gridCls = isFood ? 'food-grid' : 'products-grid';
  const cards = Array.from({ length: count }, () => `<div class="${cls}"></div>`).join('');
  return `<div class="${gridCls}" aria-busy="true" aria-label="Se încarcă">${cards}</div>`;
}

function getOfferBadgeClass(offerType) {
  const key = String(offerType || '').toLowerCase();
  if (key.includes('1+1')) return 'badge-offer-accent';
  if (key.includes('voucher')) return 'badge-warning';
  if (key.includes('combo')) return 'badge-soft';
  return 'badge-muted';
}

function renderResultsHeader({ backHref, backLabel, title, total, offers = 0 }, ctx) {
  const { escapeHtml, formatItemsCount } = ctx;
  const counts = [];
  if (total > 0 || offers === 0) counts.push(formatItemsCount(total));
  if (offers > 0) counts.push(formatItemsCount(offers, 'food'));
  return `
    <section class="page-header">
      <a href="${escapeHtml(backHref)}" class="back-link">${escapeHtml(backLabel)}</a>
      <h1 class="page-title">${escapeHtml(title)}</h1>
      <p class="page-subtitle">${escapeHtml(counts.join(' · '))}</p>
    </section>
  `;
}

function renderStoreHeader(store, category, total, ctx) {
  const { escapeHtml, getStoreMonogram, formatItemsCount, renderStarIcon } = ctx;
  const isFav = Boolean(store.is_favorite);
  const officialUrl = safeHttpUrl(store.official_url);
  const categorySlug = category?.slug || '';
  const categoryName = ctx.categoryLabel(category?.name || 'Categorii');
  const backHref = categorySlug ? `#/categorie/${encodeURIComponent(categorySlug)}` : '#/';
  const countText = formatItemsCount(total, category?.type);
  const favLabel = isFav
    ? `Scoate ${store.name} din magazine favorite`
    : `Adaugă ${store.name} la magazine favorite`;

  return `
    <section class="page-header store-page-header">
      <a href="${escapeHtml(backHref)}" class="back-link">${escapeHtml(categoryName)}</a>
      <div class="store-header-main">
        <div class="store-header-identity">
          <div class="card store-header-logo" aria-hidden="true">
            <img
              src="/images/logos/${encodeURIComponent(store.slug)}.png"
              data-try-srcs="/images/logos/${encodeURIComponent(store.slug)}.svg,/images/logos/${encodeURIComponent(store.slug)}.webp,/images/logos/${encodeURIComponent(store.slug)}.jpg"
              alt=""
              class="store-logo-img"
            />
            <div class="store-monogram" data-img-fallback hidden>${escapeHtml(getStoreMonogram(store.name))}</div>
          </div>
          <div class="store-header-text">
            <h1 class="page-title store-page-title">${escapeHtml(store.name)}</h1>
            <div class="store-header-meta">
              <span id="store-items-count">${escapeHtml(countText)}</span>
              ${store.synced_at ? `<span class="meta-dot" aria-hidden="true">&middot;</span> <span>${escapeHtml(formatSyncedAt(store.synced_at))}</span>` : ''}
              ${
                officialUrl
                  ? `<span class="meta-dot" aria-hidden="true">&middot;</span>
                     <a href="${escapeHtml(officialUrl)}" class="store-official-link" target="_blank" rel="noopener noreferrer">
                       Site oficial ${renderExternalIcon()}
                     </a>`
                  : ''
              }
            </div>
          </div>
        </div>
        <button
          type="button"
          class="fav-btn store-fav-toggle${isFav ? ' is-active' : ''}"
          id="store-fav-btn"
          data-store-id="${escapeHtml(store.id)}"
          data-is-favorite="${isFav ? 'true' : 'false'}"
          aria-label="${escapeHtml(favLabel)}"
          aria-pressed="${isFav ? 'true' : 'false'}"
          title="${escapeHtml(favLabel)}"
        >
          ${renderStarIcon(isFav)}
        </button>
      </div>
    </section>
  `;
}

function renderChips(legend, name, options, selected, escapeHtml) {
  if (options.length === 0) return '';
  return `
    <fieldset class="filter-field filter-chips">
      <legend>${legend}</legend>
      <div class="chip-list">
        ${options
          .map(
            ({ value, label }) =>
              `<label class="chip"><input type="checkbox" name="${name}" value="${escapeHtml(value)}"${
                selected.includes(value) ? ' checked' : ''
              } /><span>${escapeHtml(label)}</span></label>`,
          )
          .join('')}
      </div>
    </fieldset>
  `;
}

function renderFilterPanel({ kind, type, initialFilters, filterValues, isOpen, pageSize, escapeHtml }) {
  // la cautare, textul cautat este in header si nu se numara ca filtru
  const activeCount = countActiveFilters(kind === 'search' ? { ...filterValues, q: '' } : filterValues, type);
  const stores = kind !== 'store' && initialFilters?.stores?.length > 1 ? initialFilters.stores : [];
  const pageSizes = kind === 'store' ? [...PAGE_SIZES, 0] : PAGE_SIZES;
  const subcategories = Array.isArray(initialFilters?.subcategories)
    ? initialFilters.subcategories
    : [];
  const genders = Array.isArray(initialFilters?.genders) ? initialFilters.genders : [];
  const offerTypes = Array.isArray(initialFilters?.offerTypes) ? initialFilters.offerTypes : [];

  const fieldsMarkup =
    type === 'food'
      ? `
        <div class="filter-field filter-field-search">
          <label for="filter-q">Caută ofertă</label>
          <input
            type="search"
            id="filter-q"
            name="q"
            placeholder="Ex: burger, meniu, cafea"
            value="${escapeHtml(filterValues.q)}"
          />
        </div>
        <div class="filter-field">
          <label for="filter-offer-type">Tip ofertă</label>
          <select id="filter-offer-type" name="offerType">
            <option value="toate"${filterValues.offerType === 'toate' ? ' selected' : ''}>Toate</option>
            ${offerTypes
              .map(
                (opt) =>
                  `<option value="${escapeHtml(opt)}"${
                    String(filterValues.offerType).toLowerCase() === String(opt).toLowerCase()
                      ? ' selected'
                      : ''
                  }>${escapeHtml(opt)}</option>`,
              )
              .join('')}
          </select>
        </div>
        <div class="filter-field">
          <label for="filter-sort">Sortare</label>
          <select id="filter-sort" name="sort">
            <option value="expires_asc"${filterValues.sort === 'expires_asc' ? ' selected' : ''}>Expiră cel mai curând</option>
            <option value="price_asc"${filterValues.sort === 'price_asc' ? ' selected' : ''}>Preț crescător</option>
            <option value="newest"${filterValues.sort === 'newest' ? ' selected' : ''}>Cele mai noi</option>
          </select>
        </div>
      `
      : `
        ${
          kind === 'search'
            ? ''
            : `
              <div class="filter-field filter-field-search">
                <label for="filter-q">Caută produs</label>
                <input
                  type="search"
                  id="filter-q"
                  name="q"
                  placeholder="Caută după nume..."
                  value="${escapeHtml(filterValues.q)}"
                />
              </div>
            `
        }
        ${renderChips('Magazine (poți alege mai multe)', 'store', stores.map((s) => ({ value: s.slug, label: s.name })), filterValues.store, escapeHtml)}
        ${renderChips('Categorii (poți alege mai multe)', 'subcategory', subcategories.map((s) => ({ value: s, label: s })), filterValues.subcategory, escapeHtml)}
        ${renderChips('Noutăți', 'isNew', [{ value: '1', label: 'Doar produse noi azi' }], [filterValues.isNew], escapeHtml)}
        ${
          genders.length > 0
            ? `
              <div class="filter-field">
                <label for="filter-gender">Gen / Secțiune</label>
                <select id="filter-gender" name="gender">
                  <option value="toate"${filterValues.gender === 'toate' ? ' selected' : ''}>Toate</option>
                  ${genders
                    .map(
                      (opt) =>
                        `<option value="${escapeHtml(opt)}"${
                          String(filterValues.gender).toLowerCase() === String(opt).toLowerCase()
                            ? ' selected'
                            : ''
                        }>${escapeHtml(GENDER_LABELS[opt] || opt)}</option>`,
                    )
                    .join('')}
                </select>
              </div>
            `
            : ''
        }
        <div class="filter-field">
          <label for="filter-min-price">Preț minim (RON)</label>
          <input
            type="number"
            id="filter-min-price"
            name="minPrice"
            min="0"
            step="1"
            inputmode="decimal"
            placeholder="0"
            value="${escapeHtml(filterValues.minPrice)}"
          />
        </div>
        <div class="filter-field">
          <label for="filter-max-price">Preț maxim (RON)</label>
          <input
            type="number"
            id="filter-max-price"
            name="maxPrice"
            min="0"
            step="1"
            inputmode="decimal"
            placeholder="Orice"
            value="${escapeHtml(filterValues.maxPrice)}"
          />
        </div>
        <div class="filter-field">
          <label for="filter-min-discount">Reducere minimă</label>
          <select id="filter-min-discount" name="minDiscount">
            <option value="toate"${filterValues.minDiscount === 'toate' ? ' selected' : ''}>Toate</option>
            <option value="20"${String(filterValues.minDiscount) === '20' ? ' selected' : ''}>&ge; 20%</option>
            <option value="30"${String(filterValues.minDiscount) === '30' ? ' selected' : ''}>&ge; 30%</option>
            <option value="50"${String(filterValues.minDiscount) === '50' ? ' selected' : ''}>&ge; 50%</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="filter-sort">Sortare</label>
          <select id="filter-sort" name="sort">
            <option value="discount_desc"${filterValues.sort === 'discount_desc' ? ' selected' : ''}>Reducere maximă</option>
            <option value="price_asc"${filterValues.sort === 'price_asc' ? ' selected' : ''}>Preț crescător</option>
            <option value="price_desc"${filterValues.sort === 'price_desc' ? ' selected' : ''}>Preț descrescător</option>
            <option value="name_asc"${filterValues.sort === 'name_asc' ? ' selected' : ''}>Nume A&ndash;Z</option>
          </select>
        </div>
        <div class="filter-field">
          <label for="filter-page-size">Produse pe pagină</label>
          <select id="filter-page-size">
            ${pageSizes
              .map((size) => `<option value="${size}"${size === pageSize ? ' selected' : ''}>${size || 'Toate'}</option>`)
              .join('')}
          </select>
        </div>
      `;

  return `
    <div class="store-toolbar">
      <button
        type="button"
        class="btn filter-toggle-btn${activeCount > 0 ? ' has-active-filters' : ''}"
        id="filter-toggle-btn"
        aria-expanded="${isOpen ? 'true' : 'false'}"
        aria-controls="store-filter-panel"
      >
        ${renderFilterIcon()}
        <span>Filtre${activeCount > 0 ? ` (${activeCount})` : ''}</span>
      </button>
      ${
        activeCount > 0
          ? '<button type="button" class="btn-link" id="quick-reset-filters-btn">Resetează filtrele</button>'
          : ''
      }
    </div>
    <form class="card filter-panel" id="store-filter-panel"${isOpen ? '' : ' hidden'}>
      <div class="filter-grid">
        ${fieldsMarkup}
      </div>
      <div class="filter-actions">
        <button type="submit" class="btn btn-primary">Aplică filtre</button>
        <button type="button" class="btn" id="filter-reset-btn">Resetează</button>
      </div>
    </form>
  `;
}

export function renderProductCard(item, escapeHtml, { linkStore = true } = {}) {
  const imageUrl = safeHttpUrl(item.image_url);
  const productUrl = safeHttpUrl(item.product_url) || safeHttpUrl(item.official_url);
  const discount = Number(item.discount_percent);
  const hasDiscount = Number.isFinite(discount) && discount > 0;
  const wasCheaper = item.lowest_price !== null && Number(item.lowest_price) < Number(item.new_price);
  const oldPriceText = formatRon(item.old_price);
  const newPriceText = formatRon(item.new_price);
  const isFav = Boolean(item.is_favorite);
  const cartQty = Number(item.cart_quantity) || 0;
  const favLabel = isFav
    ? `Scoate ${item.name} din favorite`
    : `Adaugă ${item.name} la favorite`;

  return `
    <article class="card product-card${item.category_slug === 'haine' ? ' is-clothing' : ''}">
      <div class="product-media">
        ${
          imageUrl
            ? `<img
                 src="${escapeHtml(imageUrl)}"
                 alt="${escapeHtml(item.name)}"
                 class="product-image"
                 loading="lazy"
                 decoding="async"
                 data-fallback-name="${escapeHtml(item.name)}"
               />`
            : `<div class="product-image-fallback" aria-hidden="true">
                 <span>${escapeHtml(String(item.name || '?').slice(0, 2).toUpperCase())}</span>
               </div>`
        }
        ${hasDiscount ? `<span class="discount-badge">-${escapeHtml(Math.round(discount))}%</span>` : ''}
        ${item.is_new ? '<span class="new-badge">Nou</span>' : ''}
        <button
          type="button"
          class="fav-btn heart-btn product-heart-btn${isFav ? ' is-active' : ''}"
          data-item-type="product"
          data-item-id="${escapeHtml(item.id)}"
          data-is-favorite="${isFav ? 'true' : 'false'}"
          data-item-name="${escapeHtml(item.name)}"
          aria-label="${escapeHtml(favLabel)}"
          aria-pressed="${isFav ? 'true' : 'false'}"
          title="${escapeHtml(favLabel)}"
        >
          ${renderHeartIcon(isFav)}
        </button>
      </div>
      <div class="product-body">
        ${
          linkStore
            ? `<a href="#/magazin/${encodeURIComponent(item.store_slug)}" class="item-store-link">${escapeHtml(item.store_name)}</a>`
            : `<span class="product-brand">${escapeHtml(item.store_name)}</span>`
        }
        <h2 class="product-title">${escapeHtml(item.name)}</h2>
        <div class="product-prices${hasDiscount ? ' is-reduced' : ''}">
          ${oldPriceText ? `<span class="price-old">${escapeHtml(oldPriceText)}</span>` : ''}
          ${newPriceText ? `<span class="price-new">${escapeHtml(newPriceText)}</span>` : ''}
          ${wasCheaper ? `<span class="price-note">Cel mai mic preț văzut: ${escapeHtml(formatRon(item.lowest_price))}</span>` : ''}
        </div>
        <div class="product-actions">
          ${
            productUrl
              ? `<a href="${escapeHtml(productUrl)}" class="btn btn-sm btn-ghost" target="_blank" rel="noopener noreferrer">Vezi produsul</a>`
              : ''
          }
          <button
            type="button"
            class="btn btn-primary btn-sm add-cart-btn${cartQty > 0 ? ' is-in-cart' : ''}"
            data-product-id="${escapeHtml(item.id)}"
            data-product-name="${escapeHtml(item.name)}"
            data-cart-qty="${escapeHtml(cartQty)}"
          >
            ${cartQty > 0 ? `În coș (${cartQty})` : 'Adaugă în coș'}
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderFoodOfferCard(offer, storeOfficialUrl, escapeHtml) {
  const offerUrl = safeHttpUrl(offer.offer_url) || safeHttpUrl(storeOfficialUrl);
  const isFav = Boolean(offer.is_favorite);
  const hasPrice =
    offer.price !== null &&
    offer.price !== undefined &&
    String(offer.price).trim() !== '' &&
    Number.isFinite(Number(offer.price));
  const priceText = hasPrice ? formatRon(offer.price) : '';
  const discount = Number(offer.discount_percent);
  const hasDiscount = Number.isFinite(discount) && discount > 0;
  const expiresText = formatDateRo(offer.expires_at);
  const favLabel = isFav
    ? `Scoate oferta ${offer.title} din favorite`
    : `Adaugă oferta ${offer.title} la favorite`;

  return `
    <article class="card food-card">
      ${
        safeHttpUrl(offer.image_url)
          ? `<div class="product-media"><img src="${escapeHtml(safeHttpUrl(offer.image_url))}" alt="${escapeHtml(offer.title)}" class="product-image" loading="lazy" decoding="async" data-fallback-name="${escapeHtml(offer.title)}" /></div>`
          : ''
      }
      <div class="food-card-top">
        <div class="food-badges">
          ${
            offer.offer_type
              ? `<span class="badge ${getOfferBadgeClass(offer.offer_type)}">${escapeHtml(offer.offer_type)}</span>`
              : ''
          }
          ${hasDiscount ? `<span class="badge badge-discount">-${escapeHtml(Math.round(discount))}%</span>` : ''}
        </div>
        <button
          type="button"
          class="fav-btn heart-btn${isFav ? ' is-active' : ''}"
          data-item-type="food_offer"
          data-item-id="${escapeHtml(offer.id)}"
          data-is-favorite="${isFav ? 'true' : 'false'}"
          data-item-name="${escapeHtml(offer.title)}"
          aria-label="${escapeHtml(favLabel)}"
          aria-pressed="${isFav ? 'true' : 'false'}"
          title="${escapeHtml(favLabel)}"
        >
          ${renderHeartIcon(isFav)}
        </button>
      </div>
      <div class="food-card-body">
        ${offer.store_name ? `<a href="#/magazin/${encodeURIComponent(offer.store_slug)}" class="item-store-link">${escapeHtml(offer.store_name)}</a>` : ''}
        <h2 class="food-title">${escapeHtml(offer.title)}</h2>
        ${offer.description ? `<p class="food-description">${escapeHtml(offer.description)}</p>` : ''}
        <div class="food-meta-row${hasDiscount ? ' is-reduced' : ''}">
          ${offer.old_price ? `<span class="price-old">${escapeHtml(formatRon(offer.old_price))}</span>` : ''}
          ${priceText ? `<span class="food-price">${escapeHtml(priceText)}</span>` : ''}
          ${
            expiresText
              ? `<span class="food-expiry">Expiră la ${escapeHtml(expiresText)}</span>`
              : ''
          }
        </div>
      </div>
      ${
        offerUrl
          ? `<div class="food-card-actions">
               <a href="${escapeHtml(offerUrl)}" class="btn btn-sm" target="_blank" rel="noopener noreferrer">Vezi oferta</a>
             </div>`
          : ''
      }
    </article>
  `;
}

export function attachImageFallbacks(container) {
  const images = container.querySelectorAll('img.product-image');
  for (const img of images) {
    img.addEventListener('error', () => {
      const name = img.dataset.fallbackName || '?';
      const fallback = document.createElement('div');
      fallback.className = 'product-image-fallback';
      fallback.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = String(name).trim().slice(0, 2).toUpperCase() || '?';
      fallback.appendChild(label);
      img.replaceWith(fallback);
    });
  }
}

export function bindItemEvents(container, ctx) {
  const { state, isCurrent, showToast, updateHeaderUI, handleUnauthorized } = ctx;
  const showAuthRequiredToast = (message) =>
    showToast(message, { linkHref: '#/cont', linkText: 'Mergi la Cont' });

  const itemFavButtons = container.querySelectorAll('.heart-btn[data-item-id]');
  for (const btn of itemFavButtons) {
    btn.addEventListener('click', async () => {
      if (!state.user) {
        showAuthRequiredToast('Conectează-te pentru a salva produse și oferte la favorite.');
        return;
      }

      const itemType = btn.dataset.itemType;
      const itemId = Number(btn.dataset.itemId);
      const isFav = btn.dataset.isFavorite === 'true';
      const itemName = btn.dataset.itemName || 'Elementul';

      btn.disabled = true;
      try {
        if (isFav) {
          await removeFavoriteItem(itemType, itemId);
          showToast(`${itemName} a fost scos din favorite.`);
        } else {
          await addFavoriteItem(itemType, itemId);
          showToast(`${itemName} a fost adăugat la favorite.`);
        }
        if (!isCurrent()) return;

        const nextFav = !isFav;
        btn.dataset.isFavorite = nextFav ? 'true' : 'false';
        btn.setAttribute('aria-pressed', nextFav ? 'true' : 'false');
        btn.classList.toggle('is-active', nextFav);
        const labelPrefix = itemType === 'food_offer' ? 'oferta ' : '';
        const nextLabel = nextFav
          ? `Scoate ${labelPrefix}${itemName} din favorite`
          : `Adaugă ${labelPrefix}${itemName} la favorite`;
        btn.setAttribute('aria-label', nextLabel);
        btn.title = nextLabel;
        btn.innerHTML = renderHeartIcon(nextFav);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        } else {
          showToast(err?.message || 'Nu am putut actualiza favoritele.', { type: 'error' });
        }
      } finally {
        btn.disabled = false;
      }
    });
  }

  const cartButtons = container.querySelectorAll('.add-cart-btn[data-product-id]');
  for (const btn of cartButtons) {
    btn.addEventListener('click', async () => {
      if (!state.user) {
        showAuthRequiredToast('Conectează-te pentru a adăuga produse în coș.');
        return;
      }

      const productId = Number(btn.dataset.productId);
      const productName = btn.dataset.productName || 'Produsul';

      btn.disabled = true;
      try {
        const data = await addToCart(productId, 1);
        if (!isCurrent()) return;

        const totalQty = Number(data?.summary?.totalQuantity);
        if (Number.isFinite(totalQty)) {
          state.cartCount = totalQty;
          updateHeaderUI();
        }

        const updatedItem = Array.isArray(data?.items)
          ? data.items.find(
              (entry) => entry.item_type === 'product' && Number(entry.product_id) === productId,
            )
          : null;
        const nextItemQty = updatedItem
          ? Number(updatedItem.quantity) || 1
          : (Number(btn.dataset.cartQty) || 0) + 1;

        btn.dataset.cartQty = String(nextItemQty);
        btn.classList.add('is-in-cart');
        btn.textContent = `În coș (${nextItemQty})`;
        showToast(`${productName} a fost adăugat în coș.`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        } else {
          showToast(err?.message || 'Nu am putut adăuga produsul în coș.', { type: 'error' });
        }
      } finally {
        btn.disabled = false;
      }
    });
  }
}

// kind: 'store' (un magazin), 'category' (toate produsele din categorie) sau 'search' (tot catalogul)
export async function renderListingPage({ kind, slug = '', query = '' }, ctx) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    handleUnauthorized,
    formatSlugLabel,
    renderErrorBox,
    renderStarIcon,
  } = ctx;

  const initialName = kind === 'search' ? 'Caută în toate magazinele' : formatSlugLabel(slug);
  const basePath = {
    store: `#/magazin/${encodeURIComponent(slug)}`,
    category: `#/categorie/${encodeURIComponent(slug)}/produse`,
    search: '#/cauta',
  }[kind];
  document.title = `${initialName} — MiniMall Reduceri`;

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">Categorii</a>
      <h1 class="page-title">${escapeHtml(initialName)}</h1>
      <p class="page-subtitle">Se încarcă produsele și ofertele...</p>
    </section>
    ${renderItemsSkeleton(8, false)}
  `;

  let storeData = null;
  let storeType = 'products';
  let filterValues = filtersFromQuery(query, storeType);
  let filterOpen = false;
  let pageSize = readPageSize();
  if (kind !== 'store' && pageSize === 0) pageSize = PAGE_SIZES.at(-1); // "Toate" ar insemna mii de carduri
  let page = Number(new URLSearchParams(query).get('page')) || 1;
  let lastRequest = 0;

  async function fetchItems(params) {
    const paged = { ...params, page, limit: pageSize };
    if (kind === 'store') return getStoreItems(slug, paged);
    return getProducts(kind === 'category' ? { ...paged, category: slug } : paged);
  }

  function getResultsHeader({ category, total, foodOffers }) {
    if (kind === 'category') {
      const name = ctx.categoryLabel(category.name);
      return { backHref: `#/categorie/${encodeURIComponent(slug)}`, backLabel: name, title: `${name}: toate reducerile`, total };
    }
    let title = 'Toate reducerile';
    if (filterValues.q) title = `Rezultate pentru „${filterValues.q}”`;
    else if (filterValues.isNew) title = 'Produse noi azi';
    return { backHref: '#/', backLabel: 'Categorii', title, total, offers: foodOffers.length };
  }

  function renderPageContent(data) {
    storeData = data;
    const { store, category, type, total } = data;
    storeType = type === 'food' ? 'food' : 'products';
    page = data.page || 1;

    const header = kind === 'store' ? null : getResultsHeader(data);
    document.title = `${header ? header.title : store.name} — MiniMall Reduceri`;

    appEl.innerHTML = `
      ${header ? renderResultsHeader(header, ctx) : renderStoreHeader(store, category, total, ctx)}
      ${renderFilterPanel({
        kind,
        type: storeType,
        initialFilters: data.filters,
        filterValues,
        isOpen: filterOpen,
        pageSize,
        escapeHtml,
      })}
      <div id="store-items-container" tabindex="-1"></div>
    `;

    ctx.attachSmartImageFallbacks(appEl);
    renderItems();
    bindStoreEvents();
  }

  function renderItems() {
    const container = document.getElementById('store-items-container');
    if (!container) return;

    const { store, items, pages } = storeData;
    const foodOffers = page === 1 ? storeData.foodOffers || [] : [];
    const activeCount = countActiveFilters(filterValues, storeType);

    if (items.length === 0 && foodOffers.length === 0) {
      container.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Nu am găsit rezultate</h2>
          <p class="state-text">${
            activeCount > 0
              ? 'Nicio ofertă nu corespunde căutării sau filtrelor. Încearcă alte cuvinte sau resetează filtrele.'
              : 'Momentan nu există produse sau oferte active.'
          }</p>
          ${
            activeCount > 0
              ? '<button type="button" class="btn btn-primary" id="empty-reset-filters-btn">Resetează filtre</button>'
              : ''
          }
        </div>
      `;
      document
        .getElementById('empty-reset-filters-btn')
        ?.addEventListener('click', () => load(getDefaultFilters(storeType)));
      return;
    }

    const foodGrid = (offers) =>
      `<div class="food-grid">${offers.map((offer) => renderFoodOfferCard(offer, offer.official_url || store?.official_url, escapeHtml)).join('')}</div>`;

    if (storeType === 'food') {
      container.innerHTML = foodGrid(items);
    } else {
      const products = items.map((item) => renderProductCard(item, escapeHtml, { linkStore: kind !== 'store' }));
      container.innerHTML = `
        ${products.length > 0 ? `<div class="products-grid">${products.join('')}</div>` : ''}
        ${renderPager(page, pages)}
        ${foodOffers.length > 0 ? `<section class="listing-food"><h2 class="section-title">Oferte de mâncare <span class="section-count">${foodOffers.length}</span></h2>${foodGrid(foodOffers)}</section>` : ''}
      `;
    }

    for (const btn of container.querySelectorAll('.pager [data-page]')) {
      btn.addEventListener('click', async () => {
        await load(filterValues, Number(btn.dataset.page));
        const updated = document.getElementById('store-items-container');
        updated?.focus({ preventScroll: true });
        updated?.scrollIntoView();
      });
    }

    attachImageFallbacks(container);
    bindItemEvents(container, ctx);
  }

  function showAuthRequiredToast(message) {
    showToast(message, {
      linkHref: '#/cont',
      linkText: 'Mergi la Cont',
    });
  }

  function readFormValues(formEl) {
    const fd = new FormData(formEl);
    if (storeType === 'food') {
      return {
        q: String(fd.get('q') || '').trim(),
        offerType: String(fd.get('offerType') || 'toate'),
        sort: String(fd.get('sort') || 'expires_asc'),
      };
    }
    return {
      q: fd.has('q') ? String(fd.get('q')).trim() : filterValues.q,
      subcategory: fd.getAll('subcategory').map(String),
      store: fd.getAll('store').map(String),
      isNew: fd.has('isNew') ? '1' : '',
      gender: fd.has('gender') ? String(fd.get('gender') || 'toate') : 'toate',
      minPrice: String(fd.get('minPrice') || '').trim(),
      maxPrice: String(fd.get('maxPrice') || '').trim(),
      minDiscount: String(fd.get('minDiscount') || 'toate'),
      sort: String(fd.get('sort') || 'discount_desc'),
    };
  }

  async function load(nextValues, nextPage = 1) {
    filterValues = { ...nextValues };
    page = nextPage;
    const request = ++lastRequest;
    const hash = basePath + filtersToQuery(filterValues, storeType, page);
    window.history.replaceState(null, '', hash);
    state.previousHash = hash;

    const itemsContainer = document.getElementById('store-items-container');
    if (itemsContainer) {
      itemsContainer.innerHTML = renderItemsSkeleton(storeType === 'food' ? 6 : 8, storeType === 'food');
    }

    try {
      const data = await fetchItems(filterValues);
      if (!isCurrent() || request !== lastRequest) return;
      renderPageContent(data);
    } catch (err) {
      if (!isCurrent() || request !== lastRequest) return;
      const container = document.getElementById('store-items-container') || appEl;
      container.innerHTML = renderErrorBox({
        message: err?.message || 'A apărut o eroare la aplicarea filtrelor.',
        retryLabel: 'Reîncearcă',
      });
      document.getElementById('retry-btn')?.addEventListener('click', () => load(filterValues, page));
    }
  }

  function bindStoreEvents() {
    const toggleBtn = document.getElementById('filter-toggle-btn');
    const filterPanel = document.getElementById('store-filter-panel');
    if (toggleBtn && filterPanel) {
      toggleBtn.addEventListener('click', () => {
        filterOpen = !filterOpen;
        filterPanel.hidden = !filterOpen;
        toggleBtn.setAttribute('aria-expanded', filterOpen ? 'true' : 'false');
      });

      filterPanel.addEventListener('submit', (event) => {
        event.preventDefault();
        const nextValues = readFormValues(filterPanel);
        load(nextValues);
      });
    }

    const handleReset = () => {
      const defaults = getDefaultFilters(storeType);
      load(kind === 'search' ? { ...defaults, q: filterValues.q } : defaults);
    };

    document.getElementById('filter-reset-btn')?.addEventListener('click', handleReset);
    document.getElementById('quick-reset-filters-btn')?.addEventListener('click', handleReset);

    const pageSizeEl = document.getElementById('filter-page-size');
    pageSizeEl?.addEventListener('change', () => {
      pageSize = Number(pageSizeEl.value);
      savePageSize(pageSize);
      load(filterValues);
    });

    const storeFavBtn = document.getElementById('store-fav-btn');
    if (storeFavBtn && storeData?.store) {
      storeFavBtn.addEventListener('click', async () => {
        if (!state.user) {
          showAuthRequiredToast('Conectează-te pentru a salva magazine la favorite.');
          return;
        }

        const storeId = Number(storeFavBtn.dataset.storeId);
        const isFav = storeFavBtn.dataset.isFavorite === 'true';
        const storeName = storeData.store.name;

        storeFavBtn.disabled = true;
        try {
          if (isFav) {
            await removeFavoriteStore(storeId);
            showToast(`${storeName} a fost scos din favorite.`);
          } else {
            await addFavoriteStore(storeId);
            showToast(`${storeName} a fost adăugat la favorite.`);
          }
          if (!isCurrent()) return;

          const nextFav = !isFav;
          storeData.store.is_favorite = nextFav;
          storeFavBtn.dataset.isFavorite = nextFav ? 'true' : 'false';
          storeFavBtn.setAttribute('aria-pressed', nextFav ? 'true' : 'false');
          storeFavBtn.classList.toggle('is-active', nextFav);
          const nextLabel = nextFav
            ? `Scoate ${storeName} din magazine favorite`
            : `Adaugă ${storeName} la magazine favorite`;
          storeFavBtn.setAttribute('aria-label', nextLabel);
          storeFavBtn.title = nextLabel;
          storeFavBtn.innerHTML = renderStarIcon(nextFav);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
          } else {
            showToast(err?.message || 'Nu am putut actualiza lista de favorite.', { type: 'error' });
          }
        } finally {
          storeFavBtn.disabled = false;
        }
      });
    }
  }

  try {
    // tipul magazinului (produse sau mancare) se afla abia din raspuns, deci trimitem filtrele direct din link
    const params = new URLSearchParams(query);
    const data = await fetchItems(Object.fromEntries([...params.keys()].map((key) => [key, params.getAll(key)])));
    if (!isCurrent()) return;
    filterValues = filtersFromQuery(query, data.type);
    renderPageContent(data);
  } catch (err) {
    if (!isCurrent()) return;

    if (err instanceof ApiError && err.status === 404) {
      const what = kind === 'store' ? 'Magazin inexistent' : 'Categorie inexistentă';
      document.title = `${what} — MiniMall Reduceri`;
      appEl.innerHTML = `
        <section class="page-header">
          <a href="#/" class="back-link">Categorii</a>
          <h1 class="page-title">${what}</h1>
        </section>
        ${renderErrorBox({
          title: 'Pagina nu a fost găsită',
          message: 'Adresa accesată nu corespunde niciunui magazin sau categorii disponibile.',
          retryLabel: '',
          backHref: '#/',
          backLabel: 'Înapoi la categorii',
        })}
      `;
      return;
    }

    appEl.innerHTML = `
      <section class="page-header">
        <a href="#/" class="back-link">Categorii</a>
        <h1 class="page-title">${escapeHtml(initialName)}</h1>
      </section>
      ${renderErrorBox({
        message: err?.message || 'A apărut o eroare la încărcarea magazinului.',
        retryLabel: 'Reîncearcă',
        backHref: '#/',
        backLabel: 'Înapoi la categorii',
      })}
    `;
    document.getElementById('retry-btn')?.addEventListener('click', () => {
      renderListingPage({ kind, slug, query }, ctx);
    });
  }
}
