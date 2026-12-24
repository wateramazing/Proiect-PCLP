import {
  ApiError,
  register,
  login,
  logout,
  getCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
  getFavoriteStores,
  getFavoriteItems,
  removeFavoriteStore,
  removeFavoriteItem,
} from './api.js';

const ronFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 0,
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

function isNumericValue(value) {
  return (
    value !== null &&
    value !== undefined &&
    String(value).trim() !== '' &&
    Number.isFinite(Number(value))
  );
}

function getOfferBadgeClass(offerType) {
  const key = String(offerType || '').toLowerCase();
  if (key.includes('1+1')) return 'badge-offer-accent';
  if (key.includes('voucher')) return 'badge-warning';
  if (key.includes('combo')) return 'badge-soft';
  return 'badge-muted';
}

function renderHeartIcon(isActive) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="${isActive ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
  </svg>`;
}

function renderTrashIcon() {
  return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polyline points="3 6 5 6 21 6"></polyline>
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
    <path d="M10 11v6"></path>
    <path d="M14 11v6"></path>
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
  </svg>`;
}

function attachImageFallbacks(container) {
  const images = container.querySelectorAll('img[data-fallback-name]');
  for (const img of images) {
    img.addEventListener('error', () => {
      const name = img.dataset.fallbackName || '?';
      const fallback = document.createElement('div');
      fallback.className = img.dataset.fallbackClass || 'product-image-fallback';
      fallback.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = String(name).trim().slice(0, 2).toUpperCase() || '?';
      fallback.appendChild(label);
      img.replaceWith(fallback);
    });
  }
}

function renderAuthRequiredState(title, subtitle, message, escapeHtml) {
  return `
    <section class="page-header">
      <a href="#/" class="back-link">&larr; Categorii</a>
      <h1 class="page-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </section>
    <div class="state-box">
      <h2 class="state-title">Autentificare necesara</h2>
      <p class="state-text">${escapeHtml(message)}</p>
      <a href="#/cont" class="btn btn-primary">Mergi la Cont</a>
    </div>
  `;
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/* =========================================================
   #/cont — Account / Login / Register
   ========================================================= */

export async function renderAccountPage(ctx) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized,
    getStoreMonogram,
  } = ctx;

  document.title = state.user ? `Cont: ${state.user.username} — MiniMall Reduceri` : 'Cont — MiniMall Reduceri';

  if (state.user) {
    renderLoggedInProfile();
    return;
  }

  let activeTab = 'login';
  renderAuthForms();

  function renderLoggedInProfile() {
    const user = state.user;
    const createdAtText = formatDateRo(user.created_at) || '—';
    const initials = getStoreMonogram(user.username || user.email || 'U');

    appEl.innerHTML = `
      <section class="page-header">
        <a href="#/" class="back-link">&larr; Categorii</a>
        <h1 class="page-title">Contul meu</h1>
        <p class="page-subtitle">Gestioneaza profilul si accesul rapid la favorite si cos.</p>
      </section>
      <div class="card profile-card">
        <div class="profile-header">
          <div class="profile-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
          <div class="profile-identity">
            <h2 class="profile-username">${escapeHtml(user.username)}</h2>
            <p class="profile-email">${escapeHtml(user.email)}</p>
          </div>
        </div>
        <dl class="profile-details">
          <div class="profile-detail-row">
            <dt>Nume utilizator</dt>
            <dd>${escapeHtml(user.username)}</dd>
          </div>
          <div class="profile-detail-row">
            <dt>Adresa email</dt>
            <dd>${escapeHtml(user.email)}</dd>
          </div>
          <div class="profile-detail-row">
            <dt>Cont creat la</dt>
            <dd>${escapeHtml(createdAtText)}</dd>
          </div>
        </dl>
        <div class="profile-actions">
          <a href="#/favorite" class="btn">Favorite</a>
          <a href="#/cos" class="btn">Cos (${escapeHtml(state.cartCount)})</a>
          <button type="button" class="btn btn-danger-outline" id="logout-btn">Delogare</button>
        </div>
      </div>
    `;

    const logoutBtn = document.getElementById('logout-btn');
    logoutBtn?.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Se delogheaza...';
      try {
        await logout();
        if (!isCurrent()) return;
        state.user = null;
        state.cartCount = 0;
        updateHeaderUI();
        showToast('Te-ai delogat cu succes.');
        activeTab = 'login';
        document.title = 'Cont — MiniMall Reduceri';
        renderAuthForms();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          if (isCurrent()) {
            activeTab = 'login';
            renderAuthForms();
          }
          return;
        }
        showToast(err?.message || 'Nu am putut finaliza delogarea.', { type: 'error' });
        logoutBtn.disabled = false;
        logoutBtn.textContent = 'Delogare';
      }
    });
  }

  function renderAuthForms() {
    const isLogin = activeTab === 'login';
    appEl.innerHTML = `
      <section class="page-header auth-page-header">
        <a href="#/" class="back-link">&larr; Categorii</a>
        <h1 class="page-title">${isLogin ? 'Autentificare' : 'Creeaza cont'}</h1>
        <p class="page-subtitle">${
          isLogin
            ? 'Intra in cont pentru a salva favorite si produse in cos.'
            : 'Creeaza un cont gratuit pentru a-ti salva reducerile preferate.'
        }</p>
      </section>
      <div class="card auth-card">
        <div class="auth-tabs" role="tablist" aria-label="Optiuni cont">
          <button
            type="button"
            role="tab"
            id="tab-login"
            class="auth-tab${isLogin ? ' is-active' : ''}"
            aria-selected="${isLogin ? 'true' : 'false'}"
          >
            Autentificare
          </button>
          <button
            type="button"
            role="tab"
            id="tab-register"
            class="auth-tab${!isLogin ? ' is-active' : ''}"
            aria-selected="${!isLogin ? 'true' : 'false'}"
          >
            Creeaza cont
          </button>
        </div>

        <div id="auth-error" class="form-alert form-alert-error" role="alert" hidden></div>

        ${
          isLogin
            ? `
              <form id="login-form" class="auth-form" novalidate>
                <div class="form-field">
                  <label for="login-email">Email</label>
                  <input
                    type="email"
                    id="login-email"
                    name="email"
                    autocomplete="email"
                    required
                    placeholder="nume@exemplu.ro"
                  />
                </div>
                <div class="form-field">
                  <label for="login-password">Parola</label>
                  <input
                    type="password"
                    id="login-password"
                    name="password"
                    autocomplete="current-password"
                    required
                    placeholder="Parola ta"
                  />
                </div>
                <button type="submit" class="btn btn-primary btn-block" id="auth-submit-btn">
                  Autentificare
                </button>
              </form>
            `
            : `
              <form id="register-form" class="auth-form" novalidate>
                <div class="form-field">
                  <label for="register-username">Nume utilizator</label>
                  <input
                    type="text"
                    id="register-username"
                    name="username"
                    autocomplete="username"
                    required
                    minlength="2"
                    maxlength="40"
                    placeholder="Ex: andrei_popescu"
                  />
                </div>
                <div class="form-field">
                  <label for="register-email">Email</label>
                  <input
                    type="email"
                    id="register-email"
                    name="email"
                    autocomplete="email"
                    required
                    placeholder="nume@exemplu.ro"
                  />
                </div>
                <div class="form-field">
                  <label for="register-password">Parola</label>
                  <input
                    type="password"
                    id="register-password"
                    name="password"
                    autocomplete="new-password"
                    required
                    minlength="6"
                    placeholder="Minim 6 caractere"
                  />
                </div>
                <button type="submit" class="btn btn-primary btn-block" id="auth-submit-btn">
                  Creeaza cont
                </button>
              </form>
            `
        }
      </div>
    `;

    document.getElementById('tab-login')?.addEventListener('click', () => {
      if (activeTab !== 'login') {
        activeTab = 'login';
        renderAuthForms();
      }
    });

    document.getElementById('tab-register')?.addEventListener('click', () => {
      if (activeTab !== 'register') {
        activeTab = 'register';
        renderAuthForms();
      }
    });

    const errorEl = document.getElementById('auth-error');
    const submitBtn = document.getElementById('auth-submit-btn');

    function showFormError(message) {
      if (!errorEl) return;
      errorEl.textContent = message;
      errorEl.hidden = false;
    }

    function clearFormError() {
      if (!errorEl) return;
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    async function completeAuth(user, toastMessage) {
      state.user = user;
      try {
        const cartData = await getCart();
        state.cartCount = Number(cartData?.summary?.totalQuantity) || 0;
      } catch {
        state.cartCount = 0;
      }
      updateHeaderUI();
      showToast(toastMessage);

      const target =
        state.previousHash && state.previousHash !== '#/cont' ? state.previousHash : '#/';
      window.location.hash = target;
    }

    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormError();

        const email = String(document.getElementById('login-email')?.value || '').trim();
        const password = String(document.getElementById('login-password')?.value || '');

        if (!email || !validateEmail(email)) {
          showFormError('Introdu o adresa de email valida.');
          return;
        }
        if (!password) {
          showFormError('Introdu parola.');
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Se autentifica...';
        }

        try {
          const data = await login(email, password);
          if (!isCurrent()) return;
          await completeAuth(data.user, `Bine ai revenit, ${data.user.username}!`);
        } catch (err) {
          if (!isCurrent()) return;
          if (err instanceof ApiError && err.status === 401) {
            showFormError(err.message || 'Email sau parola incorecte.');
          } else {
            showFormError(err?.message || 'Nu am putut realiza autentificarea.');
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Autentificare';
          }
        }
      });
    }

    const registerForm = document.getElementById('register-form');
    if (registerForm) {
      registerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormError();

        const username = String(document.getElementById('register-username')?.value || '').trim();
        const email = String(document.getElementById('register-email')?.value || '').trim();
        const password = String(document.getElementById('register-password')?.value || '');

        if (username.length < 2) {
          showFormError('Numele de utilizator trebuie sa aiba cel putin 2 caractere.');
          return;
        }
        if (!email || !validateEmail(email)) {
          showFormError('Introdu o adresa de email valida.');
          return;
        }
        if (password.length < 6) {
          showFormError('Parola trebuie sa aiba cel putin 6 caractere.');
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Se creeaza contul...';
        }

        try {
          const data = await register(email, username, password);
          if (!isCurrent()) return;
          await completeAuth(data.user, `Cont creat cu succes! Bine ai venit, ${data.user.username}.`);
        } catch (err) {
          if (!isCurrent()) return;
          if (err instanceof ApiError && err.status === 409) {
            showFormError(err.message || 'Exista deja un cont cu acest email.');
          } else {
            showFormError(err?.message || 'Nu am putut crea contul. Verifica datele introduse.');
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Creeaza cont';
          }
        }
      });
    }
  }
}

/* =========================================================
   #/favorite — Favorite Stores, Products & Food Offers
   ========================================================= */

export async function renderFavoritesPage(ctx) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized,
    getStoreMonogram,
    formatItemsCount,
    renderErrorBox,
    renderStarIcon,
  } = ctx;

  document.title = 'Favorite — MiniMall Reduceri';

  if (!state.user) {
    appEl.innerHTML = renderAuthRequiredState(
      'Favorite',
      'Magazinele, produsele si ofertele tale salvate',
      'Conecteaza-te pentru a vedea si gestiona lista ta de favorite.',
      escapeHtml,
    );
    return;
  }

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">&larr; Categorii</a>
      <h1 class="page-title">Favorite</h1>
      <p class="page-subtitle" id="favorites-subtitle">Se incarca lista ta de favorite...</p>
    </section>
    <div id="favorites-content">
      <div class="stores-grid" aria-busy="true" aria-label="Se incarca">
        <div class="skeleton-card"></div>
        <div class="skeleton-card"></div>
        <div class="skeleton-card"></div>
      </div>
    </div>
  `;

  let favStores = [];
  let favProducts = [];
  let favFoodOffers = [];

  async function loadFavorites() {
    try {
      const [storesData, itemsData] = await Promise.all([getFavoriteStores(), getFavoriteItems()]);
      if (!isCurrent()) return;
      favStores = Array.isArray(storesData?.stores) ? storesData.stores : [];
      favProducts = Array.isArray(itemsData?.products) ? itemsData.products : [];
      favFoodOffers = Array.isArray(itemsData?.foodOffers) ? itemsData.foodOffers : [];
      renderFavoritesContent();
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof ApiError && err.status === 401) {
        handleUnauthorized();
        appEl.innerHTML = renderAuthRequiredState(
          'Favorite',
          'Magazinele, produsele si ofertele tale salvate',
          'Sesiunea a expirat. Conecteaza-te din nou pentru a vedea favoritele.',
          escapeHtml,
        );
        return;
      }
      const subtitleEl = document.getElementById('favorites-subtitle');
      if (subtitleEl) subtitleEl.textContent = '';
      const contentEl = document.getElementById('favorites-content');
      if (contentEl) {
        contentEl.innerHTML = renderErrorBox({
          message: err?.message || 'A aparut o eroare la incarcarea favoritelor.',
          retryLabel: 'Reincearca',
        });
        document.getElementById('retry-btn')?.addEventListener('click', () => renderFavoritesPage(ctx));
      }
    }
  }

  function renderFavoritesContent() {
    const subtitleEl = document.getElementById('favorites-subtitle');
    const contentEl = document.getElementById('favorites-content');
    if (!contentEl) return;

    const totalCount = favStores.length + favProducts.length + favFoodOffers.length;
    if (subtitleEl) {
      subtitleEl.textContent =
        totalCount === 0
          ? 'Nu ai salvat inca nimic la favorite'
          : `${favStores.length} magazine · ${favProducts.length} produse · ${favFoodOffers.length} oferte mancare`;
    }

    if (totalCount === 0) {
      contentEl.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Lista de favorite este goala</h2>
          <p class="state-text">Salveaza magazinele, produsele si ofertele preferate pentru a le regasi rapid aici.</p>
          <a href="#/" class="btn btn-primary">Descopera categorii</a>
        </div>
      `;
      return;
    }

    const storesSection =
      favStores.length > 0
        ? `
          <section class="fav-section">
            <h2 class="section-title">Magazine favorite <span class="section-count">${favStores.length}</span></h2>
            <div class="stores-grid">
              ${favStores
                .map((store) => {
                  const countText = formatItemsCount(store.items_count, store.category_type);
                  return `
                    <article class="card card-interactive store-card is-favorite">
                      <a href="#/magazin/${encodeURIComponent(store.slug)}" class="store-card-link">
                        <div class="store-monogram" aria-hidden="true">${escapeHtml(getStoreMonogram(store.name))}</div>
                        <div class="store-info">
                          <h3 class="store-name">${escapeHtml(store.name)}</h3>
                          <p class="store-meta">${escapeHtml(countText)}</p>
                        </div>
                      </a>
                      <button
                        type="button"
                        class="fav-btn is-active remove-fav-store-btn"
                        data-store-id="${escapeHtml(store.id)}"
                        data-store-name="${escapeHtml(store.name)}"
                        aria-label="Scoate ${escapeHtml(store.name)} din favorite"
                        title="Scoate din favorite"
                      >
                        ${renderStarIcon(true)}
                      </button>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
        : '';

    const productsSection =
      favProducts.length > 0
        ? `
          <section class="fav-section">
            <h2 class="section-title">Produse salvate <span class="section-count">${favProducts.length}</span></h2>
            <div class="products-grid">
              ${favProducts
                .map((item) => {
                  const imageUrl = safeHttpUrl(item.image_url);
                  const productUrl = safeHttpUrl(item.product_url) || safeHttpUrl(item.official_url);
                  const discount = Number(item.discount_percent);
                  const hasDiscount = Number.isFinite(discount) && discount > 0;
                  const oldPriceText = formatRon(item.old_price);
                  const newPriceText = formatRon(item.new_price);

                  return `
                    <article class="card product-card">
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
                                 data-fallback-class="product-image-fallback"
                               />`
                            : `<div class="product-image-fallback" aria-hidden="true">
                                 <span>${escapeHtml(String(item.name || '?').slice(0, 2).toUpperCase())}</span>
                               </div>`
                        }
                        ${hasDiscount ? `<span class="discount-badge">-${escapeHtml(Math.round(discount))}%</span>` : ''}
                        <button
                          type="button"
                          class="fav-btn heart-btn product-heart-btn is-active remove-fav-item-btn"
                          data-item-type="product"
                          data-item-id="${escapeHtml(item.id)}"
                          data-item-name="${escapeHtml(item.name)}"
                          aria-label="Scoate ${escapeHtml(item.name)} din favorite"
                          title="Scoate din favorite"
                        >
                          ${renderHeartIcon(true)}
                        </button>
                      </div>
                      <div class="product-body">
                        <a href="#/magazin/${encodeURIComponent(item.store_slug)}" class="item-store-link">${escapeHtml(item.store_name)}</a>
                        <h3 class="product-title">${escapeHtml(item.name)}</h3>
                        <div class="product-prices">
                          ${oldPriceText ? `<span class="price-old">${escapeHtml(oldPriceText)}</span>` : ''}
                          ${newPriceText ? `<span class="price-new">${escapeHtml(newPriceText)}</span>` : ''}
                        </div>
                        <div class="product-actions">
                          ${
                            productUrl
                              ? `<a href="${escapeHtml(productUrl)}" class="btn btn-sm" target="_blank" rel="noopener noreferrer">Vezi produsul</a>`
                              : ''
                          }
                          <button
                            type="button"
                            class="btn btn-primary btn-sm fav-add-cart-btn"
                            data-product-id="${escapeHtml(item.id)}"
                            data-product-name="${escapeHtml(item.name)}"
                          >
                            Adauga in cos
                          </button>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          </section>
        `
        : '';

    const foodSection =
      favFoodOffers.length > 0
        ? `
          <section class="fav-section">
            <h2 class="section-title">Oferte Mancare salvate <span class="section-count">${favFoodOffers.length}</span></h2>
            <div class="food-grid">
              ${favFoodOffers
                .map((offer) => {
                  const offerUrl = safeHttpUrl(offer.offer_url) || safeHttpUrl(offer.official_url);
                  const hasPrice = isNumericValue(offer.price);
                  const priceText = hasPrice ? formatRon(offer.price) : '';
                  const discount = Number(offer.discount_percent);
                  const hasDiscount = Number.isFinite(discount) && discount > 0;
                  const expiresText = formatDateRo(offer.expires_at);

                  return `
                    <article class="card food-card">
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
                          class="fav-btn heart-btn is-active remove-fav-item-btn"
                          data-item-type="food_offer"
                          data-item-id="${escapeHtml(offer.id)}"
                          data-item-name="${escapeHtml(offer.title)}"
                          aria-label="Scoate oferta ${escapeHtml(offer.title)} din favorite"
                          title="Scoate din favorite"
                        >
                          ${renderHeartIcon(true)}
                        </button>
                      </div>
                      <div class="food-card-body">
                        <a href="#/magazin/${encodeURIComponent(offer.store_slug)}" class="item-store-link">${escapeHtml(offer.store_name)}</a>
                        <h3 class="food-title">${escapeHtml(offer.title)}</h3>
                        ${offer.description ? `<p class="food-description">${escapeHtml(offer.description)}</p>` : ''}
                        <div class="food-meta-row">
                          ${priceText ? `<span class="food-price">${escapeHtml(priceText)}</span>` : ''}
                          ${expiresText ? `<span class="food-expiry">Expira la ${escapeHtml(expiresText)}</span>` : ''}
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
                })
                .join('')}
            </div>
          </section>
        `
        : '';

    contentEl.innerHTML = `${storesSection}${productsSection}${foodSection}`;
    attachImageFallbacks(contentEl);
    bindFavoriteEvents(contentEl);
  }

  function bindFavoriteEvents(container) {
    for (const btn of container.querySelectorAll('.remove-fav-store-btn')) {
      btn.addEventListener('click', async () => {
        const storeId = Number(btn.dataset.storeId);
        const storeName = btn.dataset.storeName || 'Magazinul';
        btn.disabled = true;
        try {
          await removeFavoriteStore(storeId);
          if (!isCurrent()) return;
          favStores = favStores.filter((s) => Number(s.id) !== storeId);
          showToast(`${storeName} a fost scos din favorite.`);
          renderFavoritesContent();
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            appEl.innerHTML = renderAuthRequiredState(
              'Favorite',
              'Magazinele, produsele si ofertele tale salvate',
              'Sesiunea a expirat. Conecteaza-te din nou pentru a vedea favoritele.',
              escapeHtml,
            );
            return;
          }
          showToast(err?.message || 'Nu am putut scoate magazinul din favorite.', { type: 'error' });
          btn.disabled = false;
        }
      });
    }

    for (const btn of container.querySelectorAll('.remove-fav-item-btn')) {
      btn.addEventListener('click', async () => {
        const itemType = btn.dataset.itemType;
        const itemId = Number(btn.dataset.itemId);
        const itemName = btn.dataset.itemName || 'Elementul';
        btn.disabled = true;
        try {
          await removeFavoriteItem(itemType, itemId);
          if (!isCurrent()) return;
          if (itemType === 'product') {
            favProducts = favProducts.filter((p) => Number(p.id) !== itemId);
          } else {
            favFoodOffers = favFoodOffers.filter((f) => Number(f.id) !== itemId);
          }
          showToast(`${itemName} a fost scos din favorite.`);
          renderFavoritesContent();
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            appEl.innerHTML = renderAuthRequiredState(
              'Favorite',
              'Magazinele, produsele si ofertele tale salvate',
              'Sesiunea a expirat. Conecteaza-te din nou pentru a vedea favoritele.',
              escapeHtml,
            );
            return;
          }
          showToast(err?.message || 'Nu am putut scoate elementul din favorite.', { type: 'error' });
          btn.disabled = false;
        }
      });
    }

    for (const btn of container.querySelectorAll('.fav-add-cart-btn')) {
      btn.addEventListener('click', async () => {
        const productId = Number(btn.dataset.productId);
        const productName = btn.dataset.productName || 'Produsul';
        btn.disabled = true;
        try {
          const cartData = await addToCart(productId, 1);
          if (!isCurrent()) return;
          state.cartCount = Number(cartData?.summary?.totalQuantity) || 0;
          updateHeaderUI();
          showToast(`${productName} a fost adaugat in cos.`, {
            linkHref: '#/cos',
            linkText: 'Vezi cosul',
          });
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            appEl.innerHTML = renderAuthRequiredState(
              'Favorite',
              'Magazinele, produsele si ofertele tale salvate',
              'Sesiunea a expirat. Conecteaza-te din nou pentru a continua.',
              escapeHtml,
            );
            return;
          }
          showToast(err?.message || 'Nu am putut adauga produsul in cos.', { type: 'error' });
        } finally {
          btn.disabled = false;
        }
      });
    }
  }

  await loadFavorites();
}

/* =========================================================
   #/cos — Shopping Cart & Savings Summary
   ========================================================= */

export async function renderCartPage(ctx) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized,
    renderErrorBox,
  } = ctx;

  document.title = 'Cos — MiniMall Reduceri';

  if (!state.user) {
    appEl.innerHTML = renderAuthRequiredState(
      'Cos',
      'Produsele selectate din catalog',
      'Conecteaza-te pentru a vedea si gestiona produsele din cos.',
      escapeHtml,
    );
    return;
  }

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">&larr; Categorii</a>
      <h1 class="page-title">Cos</h1>
      <p class="page-subtitle" id="cart-subtitle">Se incarca produsele din cos...</p>
    </section>
    <div id="cart-content">
      <div class="skeleton-card" style="height:140px;margin-bottom:14px;"></div>
      <div class="skeleton-card" style="height:140px;"></div>
    </div>
  `;

  function showLoggedOutCart() {
    appEl.innerHTML = renderAuthRequiredState(
      'Cos',
      'Produsele selectate din catalog',
      'Sesiunea a expirat. Conecteaza-te din nou pentru a vedea cosul.',
      escapeHtml,
    );
  }

  function applyCartResponse(cartData) {
    const items = Array.isArray(cartData?.items) ? cartData.items : [];
    const summary = cartData?.summary || {
      itemCount: 0,
      totalQuantity: 0,
      totalOriginalPrice: 0,
      totalPrice: 0,
      totalSavings: 0,
    };

    state.cartCount = Number(summary.totalQuantity) || 0;
    updateHeaderUI();

    const subtitleEl = document.getElementById('cart-subtitle');
    const contentEl = document.getElementById('cart-content');
    if (!contentEl) return;

    if (items.length === 0) {
      if (subtitleEl) subtitleEl.textContent = 'Cosul tau este gol';
      contentEl.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Nu ai produse in cos</h2>
          <p class="state-text">Adauga produse reduse din magazine pentru a vedea totalul si economia cumulata.</p>
          <a href="#/" class="btn btn-primary">Descopera categorii</a>
        </div>
      `;
      return;
    }

    const totalQty = Number(summary.totalQuantity) || 0;
    if (subtitleEl) {
      subtitleEl.textContent = totalQty === 1 ? '1 produs in cos' : `${totalQty} produse in cos`;
    }

    const rowsMarkup = items
      .map((item) => {
        const productId = item.product_id ?? item.id;
        const qty = Number(item.quantity) || 1;
        const imageUrl = safeHttpUrl(item.image_url);
        const productUrl = safeHttpUrl(item.product_url) || safeHttpUrl(item.official_url);
        const oldPriceText = formatRon(item.old_price);
        const newPriceText = formatRon(item.new_price);
        const lineTotalText = formatRon(item.line_total);
        const lineSavings = Number(item.line_savings) || 0;
        const lineSavingsText = lineSavings > 0 ? formatRon(lineSavings) : '';

        return `
          <article class="card cart-item" data-product-id="${escapeHtml(productId)}">
            ${
              imageUrl
                ? `<div class="cart-item-media">
                     <img
                       src="${escapeHtml(imageUrl)}"
                       alt="${escapeHtml(item.name)}"
                       class="cart-item-image"
                       loading="lazy"
                       decoding="async"
                       data-fallback-name="${escapeHtml(item.name)}"
                       data-fallback-class="cart-item-fallback"
                     />
                   </div>`
                : `<div class="cart-item-media">
                     <div class="cart-item-fallback" aria-hidden="true">
                       <span>${escapeHtml(String(item.name || '?').slice(0, 2).toUpperCase())}</span>
                     </div>
                   </div>`
            }
            <div class="cart-item-main">
              <div class="cart-item-top">
                <div class="cart-item-info">
                  <a href="#/magazin/${encodeURIComponent(item.store_slug)}" class="item-store-link">${escapeHtml(item.store_name)}</a>
                  <h2 class="cart-item-title">${escapeHtml(item.name)}</h2>
                  <div class="cart-unit-prices">
                    ${oldPriceText ? `<span class="price-old">${escapeHtml(oldPriceText)}</span>` : ''}
                    ${newPriceText ? `<span class="cart-unit-new">${escapeHtml(newPriceText)} / buc.</span>` : ''}
                  </div>
                </div>
                <div class="cart-item-totals">
                  <span class="cart-line-total">${escapeHtml(lineTotalText)}</span>
                  ${lineSavingsText ? `<span class="cart-line-savings">Economisesti ${escapeHtml(lineSavingsText)}</span>` : ''}
                </div>
              </div>
              <div class="cart-item-actions">
                <div class="qty-control" role="group" aria-label="Cantitate pentru ${escapeHtml(item.name)}">
                  <button
                    type="button"
                    class="qty-btn qty-dec-btn"
                    data-product-id="${escapeHtml(productId)}"
                    data-next-qty="${escapeHtml(qty - 1)}"
                    aria-label="Scade cantitatea pentru ${escapeHtml(item.name)}"
                  >&minus;</button>
                  <span class="qty-value" aria-live="polite">${escapeHtml(qty)}</span>
                  <button
                    type="button"
                    class="qty-btn qty-inc-btn"
                    data-product-id="${escapeHtml(productId)}"
                    data-next-qty="${escapeHtml(qty + 1)}"
                    ${qty >= 99 ? 'disabled' : ''}
                    aria-label="Creste cantitatea pentru ${escapeHtml(item.name)}"
                  >+</button>
                </div>
                <div class="cart-item-links">
                  ${
                    productUrl
                      ? `<a href="${escapeHtml(productUrl)}" class="btn btn-sm" target="_blank" rel="noopener noreferrer">Vezi produsul</a>`
                      : ''
                  }
                  <button
                    type="button"
                    class="btn btn-sm btn-danger-outline cart-remove-btn"
                    data-product-id="${escapeHtml(productId)}"
                    data-product-name="${escapeHtml(item.name)}"
                    aria-label="Sterge ${escapeHtml(item.name)} din cos"
                  >
                    ${renderTrashIcon()}
                    <span>Sterge</span>
                  </button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    const totalOriginalText = formatRon(summary.totalOriginalPrice);
    const totalPriceText = formatRon(summary.totalPrice);
    const totalSavingsVal = Number(summary.totalSavings) || 0;
    const totalSavingsText = formatRon(totalSavingsVal);

    contentEl.innerHTML = `
      <div class="cart-layout">
        <div class="cart-items-list">
          ${rowsMarkup}
        </div>
        <aside class="card cart-summary" aria-label="Sumar cos">
          <h2 class="summary-title">Sumar cos</h2>
          <dl class="summary-rows">
            <div class="summary-row">
              <dt>Produse (${escapeHtml(totalQty)})</dt>
              <dd>${escapeHtml(totalOriginalText)}</dd>
            </div>
            <div class="summary-row summary-row-total">
              <dt>Total de plata</dt>
              <dd>${escapeHtml(totalPriceText)}</dd>
            </div>
          </dl>
          ${
            totalSavingsVal > 0
              ? `<div class="summary-savings-box">
                   <span>Economie totala</span>
                   <strong>${escapeHtml(totalSavingsText)}</strong>
                 </div>`
              : ''
          }
          <p class="summary-note">MiniMall Reduceri este un catalog de reduceri si nu proceseaza plati sau comenzi (checkout).</p>
          <button type="button" class="btn btn-danger-outline btn-block" id="clear-cart-btn">
            Goleste cosul
          </button>
        </aside>
      </div>
    `;

    attachImageFallbacks(contentEl);
    bindCartEvents(contentEl);
  }

  function setRowDisabled(rowEl, disabled) {
    if (!rowEl) return;
    for (const btn of rowEl.querySelectorAll('button')) {
      btn.disabled = disabled;
    }
  }

  function bindCartEvents(container) {
    for (const btn of container.querySelectorAll('.qty-btn')) {
      btn.addEventListener('click', async () => {
        const productId = Number(btn.dataset.productId);
        const nextQty = Number(btn.dataset.nextQty);
        if (!Number.isInteger(nextQty) || nextQty < 0 || nextQty > 99) {
          return;
        }
        const rowEl = btn.closest('.cart-item');
        setRowDisabled(rowEl, true);
        try {
          const data = await updateCartItem(productId, nextQty);
          if (!isCurrent()) return;
          applyCartResponse(data);
          if (nextQty === 0) {
            showToast('Produsul a fost sters din cos.');
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            showLoggedOutCart();
            return;
          }
          showToast(err?.message || 'Nu am putut actualiza cantitatea.', { type: 'error' });
          setRowDisabled(rowEl, false);
        }
      });
    }

    for (const btn of container.querySelectorAll('.cart-remove-btn')) {
      btn.addEventListener('click', async () => {
        const productId = Number(btn.dataset.productId);
        const productName = btn.dataset.productName || 'Produsul';
        const rowEl = btn.closest('.cart-item');
        setRowDisabled(rowEl, true);
        try {
          const data = await removeFromCart(productId);
          if (!isCurrent()) return;
          applyCartResponse(data);
          showToast(`${productName} a fost sters din cos.`);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            showLoggedOutCart();
            return;
          }
          showToast(err?.message || 'Nu am putut sterge produsul din cos.', { type: 'error' });
          setRowDisabled(rowEl, false);
        }
      });
    }

    const clearBtn = document.getElementById('clear-cart-btn');
    clearBtn?.addEventListener('click', async () => {
      if (!window.confirm('Sigur vrei sa golesti tot cosul?')) {
        return;
      }
      clearBtn.disabled = true;
      clearBtn.textContent = 'Se goleste...';
      try {
        const data = await clearCart();
        if (!isCurrent()) return;
        applyCartResponse(data);
        showToast('Cosul a fost golit.');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          showLoggedOutCart();
          return;
        }
        showToast(err?.message || 'Nu am putut goli cosul.', { type: 'error' });
        clearBtn.disabled = false;
        clearBtn.textContent = 'Goleste cosul';
      }
    });
  }

  try {
    const cartData = await getCart();
    if (!isCurrent()) return;
    applyCartResponse(cartData);
  } catch (err) {
    if (!isCurrent()) return;
    if (err instanceof ApiError && err.status === 401) {
      handleUnauthorized();
      showLoggedOutCart();
      return;
    }
    const subtitleEl = document.getElementById('cart-subtitle');
    if (subtitleEl) subtitleEl.textContent = '';
    const contentEl = document.getElementById('cart-content');
    if (contentEl) {
      contentEl.innerHTML = renderErrorBox({
        message: err?.message || 'A aparut o eroare la incarcarea cosului.',
        retryLabel: 'Reincearca',
      });
      document.getElementById('retry-btn')?.addEventListener('click', () => renderCartPage(ctx));
    }
  }
}
