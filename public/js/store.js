import {
  ApiError,
  getStoreItems,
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

// size 0 = toate pe o singura pagina.
export function paginate(items, page, size) {
  const pages = size > 0 ? Math.max(1, Math.ceil(items.length / size)) : 1;
  const current = Math.min(Math.max(1, page), pages);
  const visible = size > 0 ? items.slice((current - 1) * size, current * size) : items;
  return { pages, current, visible };
}

// localStorage poate arunca (stocare blocata); atunci ramane "Toate".
function readPageSize() {
  try {
    const saved = Number(localStorage.getItem(PAGE_SIZE_KEY));
    return PAGE_SIZES.includes(saved) ? saved : 0;
  } catch {
    return 0;
  }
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
    gender: 'toate',
    minPrice: '',
    maxPrice: '',
    minDiscount: 'toate',
    sort: 'discount_desc',
  };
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

  count += values.subcategory?.length || 0;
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

function renderFilterPanel({ type, initialFilters, filterValues, isOpen, pageSize, escapeHtml }) {
  const activeCount = countActiveFilters(filterValues, type);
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
        ${
          subcategories.length > 0
            ? `
              <fieldset class="filter-field filter-chips">
                <legend>Categorii (poți alege mai multe)</legend>
                <div class="chip-list">
                  ${subcategories
                    .map(
                      (opt) =>
                        `<label class="chip"><input type="checkbox" name="subcategory" value="${escapeHtml(opt)}"${
                          filterValues.subcategory.includes(opt) ? ' checked' : ''
                        } /><span>${escapeHtml(opt)}</span></label>`,
                    )
                    .join('')}
                </div>
              </fieldset>
            `
            : ''
        }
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
                        }>${escapeHtml(opt)}</option>`,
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
            ${[...PAGE_SIZES, 0]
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

function renderProductCard(item, store, isClothing, escapeHtml) {
  const storeOfficialUrl = store.official_url;
  const imageUrl = safeHttpUrl(item.image_url);
  const productUrl = safeHttpUrl(item.product_url) || safeHttpUrl(storeOfficialUrl);
  const discount = Number(item.discount_percent);
  const hasDiscount = Number.isFinite(discount) && discount > 0;
  const oldPriceText = formatRon(item.old_price);
  const newPriceText = formatRon(item.new_price);
  const isFav = Boolean(item.is_favorite);
  const cartQty = Number(item.cart_quantity) || 0;
  const favLabel = isFav
    ? `Scoate ${item.name} din favorite`
    : `Adaugă ${item.name} la favorite`;

  return `
    <article class="card product-card${isClothing ? ' is-clothing' : ''}">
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
        <span class="product-brand">${escapeHtml(store.name)}</span>
        <h2 class="product-title">${escapeHtml(item.name)}</h2>
        <div class="product-prices${hasDiscount ? ' is-reduced' : ''}">
          ${oldPriceText ? `<span class="price-old">${escapeHtml(oldPriceText)}</span>` : ''}
          ${newPriceText ? `<span class="price-new">${escapeHtml(newPriceText)}</span>` : ''}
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
        <h2 class="food-title">${escapeHtml(offer.title)}</h2>
        ${offer.description ? `<p class="food-description">${escapeHtml(offer.description)}</p>` : ''}
        <div class="food-meta-row${hasDiscount ? ' is-reduced' : ''}">
          ${offer.old_price ? `<span class="price-old">${escapeHtml(formatRon(offer.old_price))}</span>` : ''}
          ${priceText ? `<span class="food-price">${escapeHtml(priceText)}</span>` : ''}
          ${
            expiresText
              ? `<span class="food-expiry">Expira la ${escapeHtml(expiresText)}</span>`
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

function attachImageFallbacks(container) {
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

export async function renderStorePage(slug, ctx) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized,
    formatItemsCount,
    formatSlugLabel,
    renderErrorBox,
    renderStarIcon,
  } = ctx;

  const initialName = formatSlugLabel(slug);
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
  let initialFilters = null;
  let storeType = 'products';
  let filterValues = getDefaultFilters('products');
  let filterOpen = false;
  let pageSize = readPageSize();
  let page = 1;

  async function fetchItems(params = {}) {
    return getStoreItems(slug, params);
  }

  function renderPageContent(data) {
    storeData = data;
    const { store, category, type, items, total } = data;
    storeType = type === 'food' ? 'food' : 'products';

    if (!initialFilters) {
      initialFilters = {
        subcategories: Array.isArray(data.filters?.subcategories)
          ? [...data.filters.subcategories]
          : [],
        genders: Array.isArray(data.filters?.genders) ? [...data.filters.genders] : [],
        offerTypes: Array.isArray(data.filters?.offerTypes) ? [...data.filters.offerTypes] : [],
      };
      filterValues = getDefaultFilters(storeType);
    }

    document.title = `${store.name} — MiniMall Reduceri`;

    const itemsList = Array.isArray(items) ? items : [];

    appEl.innerHTML = `
      ${renderStoreHeader(store, category, total ?? itemsList.length, ctx)}
      ${renderFilterPanel({
        type: storeType,
        initialFilters,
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

    const { store, category, items } = storeData;
    const itemsList = Array.isArray(items) ? items : [];
    const activeCount = countActiveFilters(filterValues, storeType);

    if (itemsList.length === 0) {
      container.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Nu am găsit rezultate</h2>
          <p class="state-text">${
            activeCount > 0
              ? 'Nicio ofertă nu corespunde filtrelor selectate. Încearcă să le modifici sau să le resetezi.'
              : 'Momentan nu există produse sau oferte active pentru acest magazin.'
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
        ?.addEventListener('click', () => applyFilters(getDefaultFilters(storeType)));
      return;
    }

    if (storeType === 'food') {
      container.innerHTML = `
        <div class="food-grid">
          ${itemsList.map((offer) => renderFoodOfferCard(offer, store.official_url, escapeHtml)).join('')}
        </div>
      `;
    } else {
      const { pages, current, visible } = paginate(itemsList, page, pageSize);
      page = current;
      container.innerHTML = `
        <div class="products-grid">
          ${visible.map((item) => renderProductCard(item, store, category?.slug === 'haine', escapeHtml)).join('')}
        </div>
        ${renderPager(current, pages)}
      `;
    }

    for (const btn of container.querySelectorAll('.pager [data-page]')) {
      btn.addEventListener('click', () => {
        page = Number(btn.dataset.page);
        renderItems();
        container.focus({ preventScroll: true });
        container.scrollIntoView();
      });
    }

    attachImageFallbacks(container);
    bindItemEvents(container);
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
      q: String(fd.get('q') || '').trim(),
      subcategory: fd.getAll('subcategory').map(String),
      gender: fd.has('gender') ? String(fd.get('gender') || 'toate') : 'toate',
      minPrice: String(fd.get('minPrice') || '').trim(),
      maxPrice: String(fd.get('maxPrice') || '').trim(),
      minDiscount: String(fd.get('minDiscount') || 'toate'),
      sort: String(fd.get('sort') || 'discount_desc'),
    };
  }

  async function applyFilters(nextValues) {
    filterValues = { ...nextValues };
    page = 1;
    const itemsContainer = document.getElementById('store-items-container');
    if (itemsContainer) {
      itemsContainer.innerHTML = renderItemsSkeleton(storeType === 'food' ? 6 : 8, storeType === 'food');
    }

    try {
      const data = await fetchItems(filterValues);
      if (!isCurrent()) return;
      renderPageContent(data);
    } catch (err) {
      if (!isCurrent()) return;
      const container = document.getElementById('store-items-container') || appEl;
      container.innerHTML = renderErrorBox({
        message: err?.message || 'A apărut o eroare la aplicarea filtrelor.',
        retryLabel: 'Reîncearcă',
      });
      document.getElementById('retry-btn')?.addEventListener('click', () => applyFilters(filterValues));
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
        applyFilters(nextValues);
      });
    }

    const handleReset = () => {
      applyFilters(getDefaultFilters(storeType));
    };

    document.getElementById('filter-reset-btn')?.addEventListener('click', handleReset);
    document.getElementById('quick-reset-filters-btn')?.addEventListener('click', handleReset);

    const pageSizeEl = document.getElementById('filter-page-size');
    pageSizeEl?.addEventListener('change', () => {
      pageSize = Number(pageSizeEl.value);
      page = 1;
      savePageSize(pageSize);
      renderItems();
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

  // Starea se scrie si in storeData, ca sa ramana corecta dupa schimbarea paginii.
  function findItem(id) {
    return storeData?.items?.find((entry) => Number(entry.id) === id);
  }

  function bindItemEvents(container) {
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
          const record = findItem(itemId);
          if (record) record.is_favorite = nextFav;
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

          const record = findItem(productId);
          if (record) record.cart_quantity = nextItemQty;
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

  try {
    const data = await fetchItems();
    if (!isCurrent()) return;
    renderPageContent(data);
  } catch (err) {
    if (!isCurrent()) return;

    if (err instanceof ApiError && err.status === 404) {
      document.title = 'Magazin inexistent — MiniMall Reduceri';
      appEl.innerHTML = `
        <section class="page-header">
          <a href="#/" class="back-link">Categorii</a>
          <h1 class="page-title">Magazin inexistent</h1>
        </section>
        ${renderErrorBox({
          title: 'Magazinul nu a fost găsit',
          message: 'Adresa accesată nu corespunde niciunui magazin disponibil.',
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
      renderStorePage(slug, ctx);
    });
  }
}
