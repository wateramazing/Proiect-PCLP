import {
  ApiError,
  getCategories,
  getStores,
  getMe,
  getCart,
  getHighlights,
  addFavoriteStore,
  removeFavoriteStore,
} from './api.js';
import { renderListingPage, renderProductCard, bindItemEvents, attachImageFallbacks, formatSyncedAt } from './store.js';
import { renderAccountPage, renderFavoritesPage, renderCartPage } from './pages.js';

const appEl = document.getElementById('app');
const navAccountEl = document.getElementById('nav-account');
const cartBadgeEl = document.getElementById('cart-badge');
const toastContainerEl = document.getElementById('toast-container');
const searchFormEl = document.getElementById('site-search');
const searchInputEl = document.getElementById('site-search-input');

const state = {
  user: null,
  cartCount: 0,
  categories: [],
  previousHash: '#/',
};

let renderToken = 0;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeAvatarDataUrl(value) {
  if (typeof value !== 'string') {
    return '';
  }
  const trimmed = value.trim();
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function getUserFirstName(user) {
  if (!user) return '';
  const first = String(user.first_name || '').trim();
  if (first) {
    return first.split(/\s+/)[0];
  }
  const username = String(user.username || '').trim();
  if (username && !username.includes('@')) {
    return username.split(/\s+/)[0];
  }
  return '';
}

function getUserFullName(user) {
  if (!user) return '';
  const first = String(user.first_name || '').trim();
  const last = String(user.last_name || '').trim();
  if (first || last) {
    return [first, last].filter(Boolean).join(' ');
  }
  const username = String(user.username || '').trim();
  if (username && !username.includes('@')) {
    return username;
  }
  return '';
}

function attachSmartImageFallbacks(container) {
  const images = container.querySelectorAll('img[data-try-srcs]');
  for (const img of images) {
    img.addEventListener('error', () => {
      const remaining = (img.dataset.trySrcs || '').split(',').filter(Boolean);
      if (remaining.length > 0) {
        const nextSrc = remaining.shift();
        img.dataset.trySrcs = remaining.join(',');
        img.src = nextSrc;
        return;
      }
      img.hidden = true;
      const fallback = img.parentElement?.querySelector('[data-img-fallback]');
      if (fallback) {
        fallback.hidden = false;
      }
    });
  }
}

function showToast(message, { linkHref = '', linkText = '', type = 'info', duration = 3500 } = {}) {
  const toast = document.createElement('div');
  toast.className = `toast${type === 'error' ? ' toast-error' : ''}`;

  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  toast.appendChild(textSpan);

  if (linkHref && linkText) {
    const link = document.createElement('a');
    link.href = linkHref;
    link.className = 'toast-link';
    link.textContent = linkText;
    toast.appendChild(link);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Închide notificarea');
  closeBtn.textContent = '\u00d7';
  toast.appendChild(closeBtn);

  toastContainerEl.appendChild(toast);

  const timerId = window.setTimeout(() => {
    toast.remove();
  }, duration);

  closeBtn.addEventListener('click', () => {
    window.clearTimeout(timerId);
    toast.remove();
  });
}

function updateHeaderUI() {
  navAccountEl.innerHTML = '';

  if (state.user) {
    const firstName = getUserFirstName(state.user);
    const displayLabel = firstName || 'Cont';
    const avatarUrl = safeAvatarDataUrl(state.user.avatar_data);

    const avatarWrap = document.createElement('span');
    avatarWrap.className = 'nav-account-avatar';
    avatarWrap.setAttribute('aria-hidden', 'true');

    if (avatarUrl) {
      const img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = '';
      img.className = 'nav-account-avatar-img';
      avatarWrap.appendChild(img);
    } else {
      const initial = document.createElement('span');
      initial.className = 'nav-account-initial';
      initial.textContent = (firstName || state.user.email || 'C').slice(0, 1).toUpperCase();
      avatarWrap.appendChild(initial);
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'nav-account-label';
    labelSpan.textContent = displayLabel;

    navAccountEl.appendChild(avatarWrap);
    navAccountEl.appendChild(labelSpan);
    navAccountEl.title = firstName ? `Cont: ${getUserFullName(state.user)}` : 'Completează profilul';
  } else {
    navAccountEl.textContent = 'Cont';
    navAccountEl.title = 'Cont și autentificare';
  }

  if (state.cartCount > 0) {
    cartBadgeEl.textContent = String(state.cartCount);
    cartBadgeEl.hidden = false;
  } else {
    cartBadgeEl.textContent = '0';
    cartBadgeEl.hidden = true;
  }
}

function updateActiveNav(routeKey) {
  const links = document.querySelectorAll('.nav-link[data-nav]');
  for (const link of links) {
    const isActive = link.dataset.nav === routeKey;
    link.classList.toggle('is-active', isActive);
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }
}

function getCategoryIcon(slug) {
  const key = String(slug || '').toLowerCase();
  if (key.includes('haine')) {
    return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20.38 3.46L16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"></path>
    </svg>`;
  }
  if (key.includes('tehnologie') || key.includes('tech')) {
    return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect>
      <line x1="8" y1="21" x2="16" y2="21"></line>
      <line x1="12" y1="17" x2="12" y2="21"></line>
    </svg>`;
  }
  if (key.includes('cosmetic') || key.includes('ingrijire')) {
    return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z"></path>
    </svg>`;
  }
  if (key.includes('mancare') || key.includes('food')) {
    return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path>
      <path d="M7 2v20"></path>
      <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path>
    </svg>`;
  }
  return `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
    <line x1="7" y1="7" x2="7.01" y2="7"></line>
  </svg>`;
}

function getStoreMonogram(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned) return '?';
  const words = cleaned.split(/[\s&/-]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

const CATEGORY_LABELS = {
  'Haine si incaltaminte': 'Haine și încălțăminte',
  'Cosmetice si ingrijire': 'Cosmetice și îngrijire',
  Mancare: 'Mâncare',
};

function categoryLabel(name) {
  return CATEGORY_LABELS[name] || name;
}

function formatStoreCount(count) {
  const n = Number(count) || 0;
  return n === 1 ? '1 magazin' : `${n} magazine`;
}

function formatItemsCount(count, categoryType) {
  const n = Number(count) || 0;
  if (categoryType === 'food') {
    return n === 1 ? '1 ofertă activă' : `${n} oferte active`;
  }
  return n === 1 ? '1 produs redus' : `${n} produse reduse`;
}

function formatSlugLabel(slug) {
  return String(slug || '')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function parseRoute() {
  const rawHash = window.location.hash || '#/';
  const [path, query = ''] = rawHash.replace(/^#/, '').split('?');
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const cleanPath = normalized.replace(/\/+$/, '') || '/';

  if (cleanPath === '/') {
    return { name: 'home' };
  }

  const categoryMatch = cleanPath.match(/^\/categorie\/([^/]+)$/);
  if (categoryMatch) {
    return { name: 'category', slug: decodeURIComponent(categoryMatch[1]) };
  }

  const storeMatch = cleanPath.match(/^\/magazin\/([^/]+)$/);
  if (storeMatch) {
    return { name: 'store', slug: decodeURIComponent(storeMatch[1]), query };
  }

  const categoryProductsMatch = cleanPath.match(/^\/categorie\/([^/]+)\/produse$/);
  if (categoryProductsMatch) {
    return { name: 'categoryProducts', slug: decodeURIComponent(categoryProductsMatch[1]), query };
  }

  if (cleanPath === '/cauta') {
    return { name: 'search', query };
  }

  if (cleanPath === '/favorite') {
    return { name: 'favorites' };
  }

  if (cleanPath === '/cos') {
    return { name: 'cart' };
  }

  if (cleanPath === '/cont') {
    return { name: 'account' };
  }

  // linkurile din emailuri
  if (cleanPath === '/confirma-email') {
    return { name: 'account', action: 'verify', query };
  }
  if (cleanPath === '/resetare-parola') {
    return { name: 'account', action: 'reset', query };
  }

  return { name: 'notfound' };
}

function renderLoadingSkeleton(count = 4, gridClass = 'categories-grid', cardClass = 'skeleton-card') {
  const items = Array.from({ length: count }, () => `<div class="${escapeHtml(cardClass)}"></div>`).join('');
  return `<div class="${escapeHtml(gridClass)}" aria-busy="true" aria-label="Se încarcă">${items}</div>`;
}

function renderErrorBox({ title = 'Nu am putut încărca datele', message, retryLabel = 'Reîncearcă', backHref = '', backLabel = '' }) {
  return `
    <div class="state-box state-box-error" role="alert">
      <h2 class="state-title">${escapeHtml(title)}</h2>
      <p class="state-text">${escapeHtml(message)}</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
        ${retryLabel ? `<button type="button" class="btn btn-primary" id="retry-btn">${escapeHtml(retryLabel)}</button>` : ''}
        ${backHref ? `<a href="${escapeHtml(backHref)}" class="btn">${escapeHtml(backLabel || 'Înapoi')}</a>` : ''}
      </div>
    </div>
  `;
}

function renderStarIcon(isActive) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="${isActive ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
  </svg>`;
}

async function renderHomeHighlights(ctx) {
  let data;
  try {
    data = await getHighlights();
  } catch {
    return; // categoriile raman utilizabile si fara aceasta sectiune
  }
  const container = document.getElementById('home-highlights');
  if (!ctx.isCurrent() || !container || data.deals.length === 0) return;

  const meta = [
    data.new_count > 0 ? `<a href="#/cauta?isNew=1" class="home-deals-link">${escapeHtml(data.new_count)} ${data.new_count === 1 ? 'produs nou' : 'produse noi'} azi</a>` : '',
    escapeHtml(formatSyncedAt(data.synced_at)),
  ].filter(Boolean);
  container.innerHTML = `
    <div class="home-deals-head">
      <h2 class="section-title">Cele mai mari reduceri</h2>
      <p class="home-deals-meta">${meta.join(' · ')}</p>
    </div>
    <div class="products-grid">${data.deals.map((item) => renderProductCard(item, escapeHtml)).join('')}</div>
  `;
  attachImageFallbacks(container);
  bindItemEvents(container, ctx);
}

async function renderHome(token, ctx) {
  updateActiveNav('home');
  document.title = 'MiniMall Reduceri';

  appEl.innerHTML = `
    <section class="page-header home-hero">
      <h1 class="page-title">Alege o <span>categorie</span></h1>
      <p class="page-subtitle">Vezi rapid reducerile și ofertele active din magazinele preferate de mall.</p>
    </section>
    <div id="home-content">${renderLoadingSkeleton(4, 'categories-grid', 'skeleton-category-card')}</div>
    <section id="home-highlights" class="home-highlights"></section>
  `;
  renderHomeHighlights(ctx);

  const contentEl = document.getElementById('home-content');
  try {
    const data = await getCategories();
    if (token !== renderToken) return;

    const categories = Array.isArray(data?.categories) ? data.categories : [];
    state.categories = categories;

    if (categories.length === 0) {
      contentEl.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Nu există categorii momentan</h2>
          <p class="state-text">Revino în curând sau încearcă să reîncarci pagina.</p>
          <button type="button" class="btn btn-primary" id="retry-btn">Reîncearcă</button>
        </div>
      `;
      document.getElementById('retry-btn')?.addEventListener('click', () => renderCurrentRoute());
      return;
    }

    contentEl.innerHTML = `
      <div class="categories-grid">
        ${categories
          .map((cat) => {
            const safeSlug = encodeURIComponent(cat.slug);
            return `
              <a href="#/categorie/${safeSlug}" class="card card-interactive category-card">
                <div class="category-media">
                  <img
                    src="/images/categories/${safeSlug}.svg"
                    data-try-srcs="/images/categories/${safeSlug}.jpg"
                    alt="${escapeHtml(categoryLabel(cat.name))}"
                    class="category-photo"
                    loading="lazy"
                    decoding="async"
                  />
                  <div class="category-photo-fallback" data-img-fallback hidden aria-hidden="true">
                    ${getCategoryIcon(cat.slug)}
                  </div>
                </div>
                <div class="category-card-footer">
                  <div class="category-body">
                    <h2 class="category-title">${escapeHtml(categoryLabel(cat.name))}</h2>
                    <p class="category-meta">${escapeHtml(formatStoreCount(cat.store_count))}</p>
                  </div>
                  <svg class="category-arrow" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </div>
              </a>
            `;
          })
          .join('')}
      </div>
    `;

    attachSmartImageFallbacks(contentEl);
  } catch (err) {
    if (token !== renderToken) return;
    contentEl.innerHTML = renderErrorBox({
      message: err?.message || 'A apărut o eroare la încărcarea categoriilor.',
      retryLabel: 'Reîncearcă',
    });
    document.getElementById('retry-btn')?.addEventListener('click', () => renderCurrentRoute());
  }
}

function renderStoresMarkup(stores) {
  if (stores.length === 0) {
    return `
      <div class="state-box">
        <h2 class="state-title">Nu există magazine în această categorie</h2>
        <p class="state-text">Alege o altă categorie pentru a vedea reducerile disponibile.</p>
        <a href="#/" class="btn">Înapoi la categorii</a>
      </div>
    `;
  }

  return `
    <div class="stores-grid">
      ${stores
        .map((store) => {
          const isFav = Boolean(store.is_favorite);
          const countText = formatItemsCount(store.items_count, store.category_type);
          const safeSlug = encodeURIComponent(store.slug);
          const favLabel = isFav
            ? `Scoate ${store.name} din favorite`
            : `Adaugă ${store.name} la favorite`;

          return `
            <article class="card card-interactive store-card${isFav ? ' is-favorite' : ''}">
              <a href="#/magazin/${safeSlug}" class="store-logo-area" aria-label="Deschide ${escapeHtml(store.name)}">
                <img
                  src="/images/logos/${safeSlug}.png"
                  data-try-srcs="/images/logos/${safeSlug}.svg,/images/logos/${safeSlug}.webp,/images/logos/${safeSlug}.jpg"
                  alt="Logo ${escapeHtml(store.name)}"
                  class="store-logo-img"
                  loading="lazy"
                  decoding="async"
                />
                <div class="store-logo-fallback" data-img-fallback hidden aria-hidden="true">
                  ${escapeHtml(getStoreMonogram(store.name))}
                </div>
              </a>
              <div class="store-card-body">
                <a href="#/magazin/${safeSlug}" class="store-card-info-link">
                  <div class="store-name-row">
                    <h2 class="store-name">${escapeHtml(store.name)}</h2>
                    ${isFav ? '<span class="badge badge-warning">Favorit</span>' : ''}
                  </div>
                  <p class="store-meta">${escapeHtml(countText)}</p>
                </a>
                <button
                  type="button"
                  class="fav-btn${isFav ? ' is-active' : ''}"
                  data-store-id="${escapeHtml(store.id)}"
                  data-is-favorite="${isFav ? 'true' : 'false'}"
                  data-store-name="${escapeHtml(store.name)}"
                  aria-label="${escapeHtml(favLabel)}"
                  aria-pressed="${isFav ? 'true' : 'false'}"
                  title="${escapeHtml(favLabel)}"
                >
                  ${renderStarIcon(isFav)}
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

async function renderCategory(slug, token) {
  updateActiveNav('home');
  const cachedCategory = state.categories.find((c) => c.slug.toLowerCase() === slug.toLowerCase());
  const initialTitle = categoryLabel(cachedCategory ? cachedCategory.name : formatSlugLabel(slug));
  document.title = `${initialTitle} — MiniMall Reduceri`;

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">Categorii</a>
      <h1 class="page-title" id="category-title">${escapeHtml(initialTitle)}</h1>
      <p class="page-subtitle" id="category-subtitle">Se încarcă lista de magazine...</p>
    </section>
    <div id="category-content">${renderLoadingSkeleton(6, 'stores-grid', 'skeleton-store-card')}</div>
  `;

  const titleEl = document.getElementById('category-title');
  const subtitleEl = document.getElementById('category-subtitle');
  const contentEl = document.getElementById('category-content');

  try {
    const data = await getStores(slug);
    if (token !== renderToken) return;

    const stores = Array.isArray(data?.stores) ? data.stores : [];
    const categoryName = categoryLabel(stores[0]?.category_name || initialTitle);
    titleEl.textContent = categoryName;
    subtitleEl.textContent = `${formatStoreCount(stores.length)}${state.user ? ' · Magazinele favorite apar primele' : ''}`;
    document.title = `${categoryName} — MiniMall Reduceri`;

    const productCount = stores.reduce((sum, s) => sum + (s.category_type === 'food' ? 0 : s.items_count), 0);
    const allProductsLink =
      productCount > 0
        ? `<a href="#/categorie/${encodeURIComponent(slug)}/produse" class="btn btn-primary all-products-link">Vezi toate cele ${productCount.toLocaleString('ro-RO')} produse</a>`
        : '';
    contentEl.innerHTML = allProductsLink + renderStoresMarkup(stores);
    attachSmartImageFallbacks(contentEl);
    bindFavoriteButtons(contentEl, slug, token);
  } catch (err) {
    if (token !== renderToken) return;
    const isInvalid = err instanceof ApiError && (err.status === 400 || err.status === 404);
    subtitleEl.textContent = '';

    if (isInvalid) {
      titleEl.textContent = 'Categorie indisponibilă';
      contentEl.innerHTML = renderErrorBox({
        title: 'Categoria nu există',
        message: 'Categoria căutată nu a fost găsită. Alege una dintre categoriile disponibile.',
        retryLabel: '',
        backHref: '#/',
        backLabel: 'Înapoi la categorii',
      });
      return;
    }

    contentEl.innerHTML = renderErrorBox({
      message: err?.message || 'A apărut o eroare la încărcarea magazinelor.',
      retryLabel: 'Reîncearcă',
      backHref: '#/',
      backLabel: 'Înapoi la categorii',
    });
    document.getElementById('retry-btn')?.addEventListener('click', () => renderCurrentRoute());
  }
}

function bindFavoriteButtons(container, categorySlug, token) {
  const buttons = container.querySelectorAll('.fav-btn[data-store-id]');
  for (const btn of buttons) {
    btn.addEventListener('click', async () => {
      if (!state.user) {
        showToast('Conectează-te pentru a salva magazine la favorite.', {
          linkHref: '#/cont',
          linkText: 'Mergi la Cont',
        });
        return;
      }

      const storeId = Number(btn.dataset.storeId);
      const isCurrentlyFavorite = btn.dataset.isFavorite === 'true';
      const storeName = btn.dataset.storeName || 'Magazinul';

      btn.disabled = true;
      try {
        if (isCurrentlyFavorite) {
          await removeFavoriteStore(storeId);
          showToast(`${storeName} a fost scos din favorite.`);
        } else {
          await addFavoriteStore(storeId);
          showToast(`${storeName} a fost adăugat la favorite.`);
        }

        if (token !== renderToken) return;
        await renderCategory(categorySlug, token);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          state.user = null;
          state.cartCount = 0;
          updateHeaderUI();
          showToast('Sesiunea a expirat. Conectează-te din nou.', {
            linkHref: '#/cont',
            linkText: 'Mergi la Cont',
          });
        } else {
          showToast(err?.message || 'Nu am putut actualiza lista de favorite.', { type: 'error' });
        }
        btn.disabled = false;
      }
    });
  }
}

function renderPlaceholder({ navKey, title, subtitle, message, backHref = '#/', backLabel = 'Înapoi la categorii' }) {
  updateActiveNav(navKey);
  document.title = `${title} — MiniMall Reduceri`;

  appEl.innerHTML = `
    <section class="page-header">
      <a href="${escapeHtml(backHref)}" class="back-link">${escapeHtml(backLabel)}</a>
      <h1 class="page-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </section>
    <div class="state-box">
      <h2 class="state-title">În curs de pregătire</h2>
      <p class="state-text">${escapeHtml(message)}</p>
      <a href="${escapeHtml(backHref)}" class="btn btn-primary">${escapeHtml(backLabel)}</a>
    </div>
  `;
}

async function renderCurrentRoute() {
  const token = ++renderToken;
  const route = parseRoute();
  const currentHash = window.location.hash || '#/';

  searchInputEl.value = route.name === 'search' ? new URLSearchParams(route.query).get('q') || '' : '';

  if (route.name !== 'account' && route.name !== 'notfound') {
    state.previousHash = currentHash;
  }

  const pageCtx = {
    appEl,
    state,
    isCurrent: () => token === renderToken,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized: () => {
      state.user = null;
      state.cartCount = 0;
      updateHeaderUI();
      showToast('Sesiunea a expirat. Conectează-te din nou.', {
        linkHref: '#/cont',
        linkText: 'Mergi la Cont',
      });
    },
    getStoreMonogram,
    getUserFirstName,
    getUserFullName,
    safeAvatarDataUrl,
    attachSmartImageFallbacks,
    formatItemsCount,
    formatSlugLabel,
    categoryLabel,
    renderErrorBox,
    renderStarIcon,
  };

  switch (route.name) {
    case 'home':
      await renderHome(token, pageCtx);
      break;
    case 'category':
      await renderCategory(route.slug, token);
      break;
    case 'store':
      updateActiveNav('home');
      await renderListingPage({ kind: 'store', slug: route.slug, query: route.query }, pageCtx);
      break;
    case 'categoryProducts':
      updateActiveNav('home');
      await renderListingPage({ kind: 'category', slug: route.slug, query: route.query }, pageCtx);
      break;
    case 'search':
      updateActiveNav('');
      await renderListingPage({ kind: 'search', query: route.query }, pageCtx);
      break;
    case 'favorites':
      updateActiveNav('favorites');
      await renderFavoritesPage(pageCtx);
      break;
    case 'cart':
      updateActiveNav('cart');
      await renderCartPage(pageCtx);
      break;
    case 'account':
      updateActiveNav('account');
      await renderAccountPage(pageCtx, route);
      break;
    default:
      renderPlaceholder({
        navKey: 'home',
        title: 'Pagina nu a fost găsită',
        subtitle: 'Adresa accesată nu există',
        message: 'Revino la pagina principală pentru a alege o categorie.',
      });
      break;
  }
}

async function initSession() {
  try {
    const meData = await getMe();
    state.user = meData?.user || null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      state.user = null;
    } else {
      state.user = null;
    }
  }

  if (state.user) {
    try {
      const cartData = await getCart();
      state.cartCount = Number(cartData?.summary?.totalQuantity) || 0;
    } catch {
      state.cartCount = 0;
    }
  } else {
    state.cartCount = 0;
  }

  updateHeaderUI();
}

// Zoom blocat pe desktop (Ctrl + rotita/taste); pe telefon se poate mari cu degetele. Ctrl+0 ramane liber, ca sa poata fi resetat un zoom deja salvat de browser.
// Zoomul din meniul browserului nu poate fi blocat de o pagina.
function blockZoom() {
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey) event.preventDefault();
    },
    { passive: false },
  );
  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['+', '-', '=', '_'].includes(event.key)) {
      event.preventDefault();
    }
  });
}

function initSearch() {
  searchFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = searchInputEl.value.trim();
    if (!q) return;
    searchInputEl.blur(); // inchide tastatura pe telefon
    window.location.hash = `#/cauta?q=${encodeURIComponent(q)}`;
  });
}

function initToTopButton() {
  const button = document.getElementById('to-top-btn');
  const update = () => {
    button.hidden = window.scrollY < 400;
  };
  window.addEventListener('scroll', update, { passive: true });
  button.addEventListener('click', () => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    appEl.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  });
  update();
}

async function bootstrap() {
  initToTopButton();
  initSearch();
  blockZoom();
  updateHeaderUI();
  await initSession();
  window.addEventListener('hashchange', renderCurrentRoute);
  await renderCurrentRoute();
}

bootstrap();