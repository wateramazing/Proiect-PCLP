import {
  ApiError,
  register,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  updateProfile,
  login,
  logout,
  changePassword,
  deleteAccount,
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
      <a href="#/" class="back-link">Categorii</a>
      <h1 class="page-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </section>
    <div class="state-box">
      <h2 class="state-title">Autentificare necesară</h2>
      <p class="state-text">${escapeHtml(message)}</p>
      <a href="#/cont" class="btn btn-primary">Mergi la Cont</a>
    </div>
  `;
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function resizeImageToDataUrl(file, size = 180) {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!file || !allowed.includes(file.type)) {
      reject(new Error('Alege o imagine JPG, PNG sau WebP.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('Imaginea este prea mare (maxim 8 MB).'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Nu am putut procesa imaginea.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Fișierul ales nu este o imagine validă.'));
    };
    img.src = objectUrl;
  });
}

function renderAvatarHtml(avatarData, fallbackInitial, extraClass, escapeHtml, safeAvatarDataUrl) {
  const safeUrl = safeAvatarDataUrl(avatarData);
  if (safeUrl) {
    return `<div class="profile-avatar ${escapeHtml(extraClass)}"><img src="${escapeHtml(safeUrl)}" alt="Poza de profil" class="profile-avatar-img" /></div>`;
  }
  return `<div class="profile-avatar ${escapeHtml(extraClass)}" aria-hidden="true">${escapeHtml(fallbackInitial)}</div>`;
}

const RESEND_DELAY_MS = 30000;

function renderEyeIcon(isVisible) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
    <circle cx="12" cy="12" r="3"></circle>
    ${isVisible ? '<line x1="3" y1="21" x2="21" y2="3"></line>' : ''}
  </svg>`;
}

// Pune butonul cu ochi in fiecare camp de parola
function addPasswordToggles(container) {
  for (const input of container.querySelectorAll('input[type="password"]')) {
    const wrap = document.createElement('div');
    wrap.className = 'password-wrap';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'password-toggle';
    const setVisible = (isVisible) => {
      input.type = isVisible ? 'text' : 'password';
      btn.title = isVisible ? 'Ascunde parola' : 'Arată parola';
      btn.setAttribute('aria-label', btn.title);
      btn.innerHTML = renderEyeIcon(isVisible);
    };
    btn.addEventListener('click', () => setVisible(input.type === 'password'));
    // afisata ca text, parola nu trebuie corectata sau trimisa la verificarea ortografica
    input.spellcheck = false;
    input.autocapitalize = 'none';
    setVisible(false);
    input.replaceWith(wrap);
    wrap.append(input, btn);
  }
}

/* =========================================================
   #/cont — Account / Login / Register / Profile Edit
   #/confirma-email, #/resetare-parola — linkurile din emailuri
   ========================================================= */

export async function renderAccountPage(ctx, { action = '', query = '' } = {}) {
  const {
    appEl,
    state,
    isCurrent,
    escapeHtml,
    showToast,
    updateHeaderUI,
    handleUnauthorized,
    getUserFirstName,
    getUserFullName,
    safeAvatarDataUrl,
  } = ctx;

  let activeTab = 'login';
  let resendTimer = 0;

  // Inaintea verificarii sesiunii: linkul poate fi deschis si cand esti logat.
  if (action) {
    const token = new URLSearchParams(query).get('token') || '';
    if (action === 'verify') renderVerifyForm(token);
    else renderResetForm(token);
    return;
  }

  if (state.user) {
    const first = getUserFirstName(state.user);
    document.title = first ? `Cont: ${first} — MiniMall Reduceri` : 'Cont — MiniMall Reduceri';
    renderLoggedInProfile();
    return;
  }

  document.title = 'Cont — MiniMall Reduceri';
  renderAuthForms();

  function bindAvatarPicker({ inputId, previewId, removeBtnId, onChange, getInitial }) {
    const inputEl = document.getElementById(inputId);
    const previewEl = document.getElementById(previewId);
    const removeBtn = document.getElementById(removeBtnId);

    function drawPreview(dataUrl) {
      if (!previewEl) return;
      previewEl.innerHTML = '';
      const safeUrl = safeAvatarDataUrl(dataUrl);
      if (safeUrl) {
        const img = document.createElement('img');
        img.src = safeUrl;
        img.alt = 'Previzualizare poza de profil';
        img.className = 'profile-avatar-img';
        previewEl.appendChild(img);
        if (removeBtn) removeBtn.hidden = false;
      } else {
        previewEl.textContent = getInitial();
        if (removeBtn) removeBtn.hidden = true;
      }
    }

    inputEl?.addEventListener('change', async () => {
      const file = inputEl.files?.[0];
      if (!file) return;
      try {
        const resized = await resizeImageToDataUrl(file, 180);
        drawPreview(resized);
        onChange(resized);
      } catch (err) {
        showToast(err?.message || 'Nu am putut încărca poza.', { type: 'error' });
        inputEl.value = '';
      }
    });

    removeBtn?.addEventListener('click', () => {
      if (inputEl) inputEl.value = '';
      drawPreview(null);
      onChange(null);
    });
  }

  function renderLoggedInProfile(forceOpenEdit = false) {
    const user = state.user;
    const firstName = String(user.first_name || '').trim();
    const lastName = String(user.last_name || '').trim();
    const fullName = getUserFullName(user) || 'Completează-ți numele';
    const createdAtText = formatDateRo(user.created_at) || '—';
    const initial = (firstName || user.email || 'U').slice(0, 1).toUpperCase();
    const needsProfileSetup = !firstName || !lastName;
    const isEditing = forceOpenEdit || needsProfileSetup;
    let pendingAvatarData = undefined; // undefined = neatinsa, null = stearsa, string = poza noua

    appEl.innerHTML = `
      <section class="page-header">
        <a href="#/" class="back-link">Categorii</a>
        <h1 class="page-title">Contul meu</h1>
        <p class="page-subtitle">Gestionează profilul, poza de profil și accesul rapid la favorite și coș.</p>
      </section>
      <div class="card profile-card">
        <div class="profile-header">
          ${renderAvatarHtml(user.avatar_data, initial, '', escapeHtml, safeAvatarDataUrl)}
          <div class="profile-identity">
            <h2 class="profile-username">${escapeHtml(fullName)}</h2>
            <p class="profile-email">${escapeHtml(user.email)}</p>
          </div>
        </div>

        <dl class="profile-details">
          <div class="profile-detail-row">
            <dt>Prenume</dt>
            <dd>${escapeHtml(firstName || 'Necompletat')}</dd>
          </div>
          <div class="profile-detail-row">
            <dt>Nume</dt>
            <dd>${escapeHtml(lastName || 'Necompletat')}</dd>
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
          <button type="button" class="btn btn-primary" id="toggle-edit-profile-btn">
            ${isEditing ? 'Ascunde editarea' : 'Editează profilul'}
          </button>
          <a href="#/favorite" class="btn">Favorite</a>
          <a href="#/cos" class="btn">Coș (${escapeHtml(state.cartCount)})</a>
          <button type="button" class="btn btn-danger-outline" id="logout-btn">Delogare</button>
        </div>

        <section id="profile-edit-section" class="profile-edit-section" ${isEditing ? '' : 'hidden'}>
          <h3 class="profile-edit-title">${needsProfileSetup ? 'Completează-ți numele și poza' : 'Editează profilul'}</h3>
          <div id="profile-error" class="form-alert form-alert-error" role="alert" hidden></div>
          <form id="profile-form" class="auth-form" novalidate>
            <div class="avatar-picker">
              <input type="file" id="edit-avatar-input" class="sr-only avatar-input" accept="image/jpeg,image/png,image/webp" />
              <label for="edit-avatar-input" class="avatar-upload" title="Alege poza de profil">
                <span class="sr-only">Alege poza de profil</span>
                <span id="edit-avatar-preview" class="profile-avatar avatar-picker-preview" aria-hidden="true">
                  ${
                    safeAvatarDataUrl(user.avatar_data)
                      ? `<img src="${escapeHtml(safeAvatarDataUrl(user.avatar_data))}" alt="" class="profile-avatar-img" />`
                      : escapeHtml(initial)
                  }
                </span>
                <span class="avatar-upload-badge" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                    </span>
              </label>
              <div class="avatar-picker-controls">
                <button
                  type="button"
                  id="edit-avatar-remove"
                  class="btn btn-sm btn-danger-outline"
                  ${safeAvatarDataUrl(user.avatar_data) ? '' : 'hidden'}
                >
                  Șterge poza
                </button>
                <p class="field-hint">Apasă pe cerc pentru a alege poza. JPG, PNG sau WebP (se redimensionează automat).</p>
              </div>
            </div>

            <div class="form-row-2col">
              <div class="form-field">
                <label for="edit-first-name">Prenume</label>
                <input
                  type="text"
                  id="edit-first-name"
                  name="firstName"
                  autocomplete="given-name"
                  required
                  minlength="2"
                  maxlength="40"
                  value="${escapeHtml(firstName)}"
                  placeholder="..."
                />
              </div>
              <div class="form-field">
                <label for="edit-last-name">Nume</label>
                <input
                  type="text"
                  id="edit-last-name"
                  name="lastName"
                  autocomplete="family-name"
                  required
                  minlength="2"
                  maxlength="40"
                  value="${escapeHtml(lastName)}"
                  placeholder="..."
                />
              </div>
            </div>

            <button type="submit" class="btn btn-primary" id="save-profile-btn">Salvează modificările</button>
          </form>
        </section>

        <details class="profile-security">
          <summary>Schimbă parola</summary>
          <form id="password-form" class="auth-form" novalidate>
            <div class="form-alert form-alert-error" role="alert" hidden></div>
            <input type="email" autocomplete="username" value="${escapeHtml(user.email)}" hidden />
            <div class="form-field">
              <label for="current-password">Parola actuală</label>
              <input type="password" id="current-password" autocomplete="current-password" required />
            </div>
            <div class="form-field">
              <label for="new-password">Parola nouă</label>
              <input type="password" id="new-password" autocomplete="new-password" minlength="6" placeholder="Minim 6 caractere" required />
            </div>
            <p class="field-hint">Vei rămâne conectat aici, dar vei fi delogat de pe celelalte dispozitive.</p>
            <button type="submit" class="btn btn-primary">Schimbă parola</button>
          </form>
        </details>

        <details class="profile-security">
          <summary>Șterge contul</summary>
          <form id="delete-account-form" class="auth-form" novalidate>
            <div class="form-alert form-alert-error" role="alert" hidden></div>
            <p class="field-hint">Se șterg definitiv contul, favoritele și coșul. Acțiunea nu poate fi anulată.</p>
            <div class="form-field">
              <label for="delete-password">Confirmă cu parola</label>
              <input type="password" id="delete-password" autocomplete="current-password" required />
            </div>
            <button type="submit" class="btn btn-danger-outline">Șterge contul definitiv</button>
          </form>
        </details>
      </div>
    `;

    addPasswordToggles(appEl);

    const editSection = document.getElementById('profile-edit-section');
    const toggleBtn = document.getElementById('toggle-edit-profile-btn');
    toggleBtn?.addEventListener('click', () => {
      if (!editSection) return;
      const nextHidden = !editSection.hidden;
      editSection.hidden = nextHidden;
      toggleBtn.textContent = nextHidden ? 'Editează profilul' : 'Ascunde editarea';
    });

    bindAvatarPicker({
      inputId: 'edit-avatar-input',
      previewId: 'edit-avatar-preview',
      removeBtnId: 'edit-avatar-remove',
      getInitial: () =>
        (String(document.getElementById('edit-first-name')?.value || user.email || 'U')
          .trim()
          .slice(0, 1)
          .toUpperCase() || 'U'),
      onChange: (val) => {
        pendingAvatarData = val;
      },
    });

    const profileForm = document.getElementById('profile-form');
    const profileErrorEl = document.getElementById('profile-error');
    const saveBtn = document.getElementById('save-profile-btn');

    profileForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (profileErrorEl) {
        profileErrorEl.textContent = '';
        profileErrorEl.hidden = true;
      }

      const nextFirst = String(document.getElementById('edit-first-name')?.value || '').trim();
      const nextLast = String(document.getElementById('edit-last-name')?.value || '').trim();

      if (nextFirst.length < 2) {
        if (profileErrorEl) {
          profileErrorEl.textContent = 'Prenumele trebuie să aibă cel puțin 2 caractere.';
          profileErrorEl.hidden = false;
        }
        return;
      }
      if (nextLast.length < 2) {
        if (profileErrorEl) {
          profileErrorEl.textContent = 'Numele trebuie să aibă cel puțin 2 caractere.';
          profileErrorEl.hidden = false;
        }
        return;
      }

      const payload = { firstName: nextFirst, lastName: nextLast };
      if (pendingAvatarData !== undefined) {
        payload.avatarData = pendingAvatarData;
      }

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Se salvează...';
      }

      try {
        const data = await updateProfile(payload);
        if (!isCurrent()) return;
        state.user = data.user;
        updateHeaderUI();
        showToast('Profilul a fost actualizat.');
        renderLoggedInProfile(false);
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          activeTab = 'login';
          renderAuthForms();
          return;
        }
        if (profileErrorEl) {
          profileErrorEl.textContent = err?.message || 'Nu am putut salva profilul.';
          profileErrorEl.hidden = false;
        }
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvează modificările';
        }
      }
    });

    bindPasswordAction('password-form', async (form) => {
      const newPassword = document.getElementById('new-password').value;
      if (newPassword.length < 6) throw new Error('Parola nouă trebuie să aibă cel puțin 6 caractere.');
      await changePassword(document.getElementById('current-password').value, newPassword);
      form.reset();
      form.closest('details').open = false;
      showToast('Parola a fost schimbată.');
    });

    bindPasswordAction('delete-account-form', async () => {
      const password = document.getElementById('delete-password').value;
      if (!password) throw new Error('Introdu parola pentru confirmare.');
      if (!window.confirm('Sigur vrei să ștergi contul definitiv?')) return;
      await deleteAccount(password);
      state.user = null;
      state.cartCount = 0;
      updateHeaderUI();
      showToast('Contul a fost șters.');
      window.location.hash = '#/';
    });

    const logoutBtn = document.getElementById('logout-btn');
    logoutBtn?.addEventListener('click', async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = 'Se deloghează...';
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

  function bindPasswordAction(formId, action) {
    const form = document.getElementById(formId);
    const errorEl = form.querySelector('[role="alert"]');
    const submitBtn = form.querySelector('[type="submit"]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitBtn.hidden) return; // Enter intr-un camp, cat timp retrimiterea asteapta
      errorEl.hidden = true;
      submitBtn.disabled = true;
      try {
        await action(form);
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          renderAuthForms();
          return;
        }
        errorEl.textContent = err?.message || 'A apărut o eroare. Încearcă din nou.';
        errorEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    });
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

    // Daca un cont vechi nu are inca prenume/nume, duce direct in #/cont sa le completeze
    if (!String(user?.first_name || '').trim() || !String(user?.last_name || '').trim()) {
      renderLoggedInProfile(true);
      return;
    }

    const target =
      state.previousHash && state.previousHash !== '#/cont' ? state.previousHash : '#/';
    window.location.hash = target;
  }

  // Pagina cu un singur formular, pentru pasii care trec prin email.
  function renderAuthStep({ title, subtitle, formId, body, submitLabel }) {
    document.title = `${title} — MiniMall Reduceri`;
    appEl.innerHTML = `
      <section class="page-header auth-page-header">
        <a href="#/cont" class="back-link" id="auth-back-link">Autentificare</a>
        <h1 class="page-title">${escapeHtml(title)}</h1>
        <p class="page-subtitle">${escapeHtml(subtitle)}</p>
      </section>
      <div class="card auth-card">
        <form id="${formId}" class="auth-form" novalidate>
          <div class="form-alert form-alert-error" role="alert" hidden></div>
          ${body}
          <button type="submit" class="btn btn-primary btn-block">${escapeHtml(submitLabel)}</button>
        </form>
      </div>
    `;
    addPasswordToggles(appEl);
    // Pasii deschisi din #/cont nu schimba adresa, deci linkul singur nu ar reafisa formularul.
    document.getElementById('auth-back-link').addEventListener('click', (event) => {
      if (window.location.hash !== '#/cont') return;
      event.preventDefault();
      activeTab = 'login';
      renderAuthForms();
    });
    appEl.focus({ preventScroll: true });
  }

  // Dupa trimitere, butonul dispare si revine dupa 30 de secunde ca "Trimite din nou".
  function showMailSent(formId, message) {
    const form = document.getElementById(formId);
    const submitBtn = form.querySelector('[type="submit"]');
    form.querySelector('.mail-status').textContent = `${message} Nu a ajuns? Caută și în Spam. Poți cere alt link după 30 de secunde.`;
    submitBtn.hidden = true;
    window.clearTimeout(resendTimer);
    resendTimer = window.setTimeout(() => {
      submitBtn.textContent = 'Trimite din nou';
      submitBtn.hidden = false;
    }, RESEND_DELAY_MS);
  }

  // justSent: contul tocmai a fost creat; altfel, autentificare cu un cont neconfirmat
  function renderCheckEmail(email, { justSent }) {
    renderAuthStep({
      title: 'Verifică-ți emailul',
      subtitle: justSent
        ? 'Mai ai un pas: deschide linkul din email ca să îți activezi contul.'
        : `Contul ${email} nu este activat. Deschide linkul de confirmare primit pe email sau cere unul nou.`,
      formId: 'resend-form',
      body: '<p class="mail-status" role="status"></p>',
      submitLabel: 'Trimite un link nou',
    });
    if (justSent) showMailSent('resend-form', `Am trimis linkul la ${email}. Este valabil 24 de ore.`);
    bindPasswordAction('resend-form', async () => {
      const data = await resendVerification(email);
      if (isCurrent()) showMailSent('resend-form', data.message);
    });
  }

  function renderVerifyForm(token) {
    renderAuthStep({
      title: 'Confirmă adresa de email',
      subtitle: 'Introdu parola aleasă la înregistrare ca să activezi contul.',
      formId: 'verify-form',
      body: `
        <div class="form-field">
          <label for="verify-password">Parola</label>
          <input type="password" id="verify-password" autocomplete="current-password" required />
        </div>
        <p class="field-hint">Dacă linkul a expirat, autentifică-te și îți putem trimite altul.</p>`,
      submitLabel: 'Activează contul',
    });
    bindPasswordAction('verify-form', async () => {
      const password = document.getElementById('verify-password').value;
      if (!password) throw new Error('Introdu parola.');
      const data = await verifyEmail(token, password);
      if (!isCurrent()) return;
      await completeAuth(data.user, 'Contul tău este activ. Bine ai venit!');
    });
  }

  function renderForgotForm(email) {
    renderAuthStep({
      title: 'Ai uitat parola?',
      subtitle: 'Îți trimitem pe email un link cu care alegi o parolă nouă.',
      formId: 'forgot-form',
      body: `
        <div class="form-field">
          <label for="forgot-email">Email</label>
          <input type="email" id="forgot-email" autocomplete="email" required placeholder="nume@exemplu.ro" value="${escapeHtml(email)}" />
        </div>
        <p class="mail-status" role="status"></p>`,
      submitLabel: 'Trimite linkul',
    });
    const form = document.getElementById('forgot-form');
    const emailInput = document.getElementById('forgot-email');
    bindPasswordAction('forgot-form', async () => {
      const value = emailInput.value.trim();
      if (!validateEmail(value)) throw new Error('Introdu o adresă de email validă.');
      const data = await forgotPassword(value);
      if (isCurrent()) showMailSent('forgot-form', `${data.message} Este valabil 30 de minute.`);
    });
    // Alta adresa inseamna alta cerere: nu are de ce sa astepte
    emailInput.addEventListener('input', () => {
      window.clearTimeout(resendTimer);
      form.querySelector('.mail-status').textContent = '';
      const submitBtn = form.querySelector('[type="submit"]');
      submitBtn.textContent = 'Trimite linkul';
      submitBtn.hidden = false;
    });
  }

  function renderResetForm(token) {
    renderAuthStep({
      title: 'Alege o parolă nouă',
      subtitle: 'Vei fi delogat de pe toate dispozitivele.',
      formId: 'reset-form',
      body: `
        <div class="form-field">
          <label for="reset-password">Parola nouă</label>
          <input type="password" id="reset-password" autocomplete="new-password" minlength="6" placeholder="Minim 6 caractere" required />
        </div>`,
      submitLabel: 'Salvează parola',
    });
    bindPasswordAction('reset-form', async () => {
      const newPassword = document.getElementById('reset-password').value;
      if (newPassword.length < 6) throw new Error('Parola nouă trebuie să aibă cel puțin 6 caractere.');
      const data = await resetPassword(token, newPassword);
      state.user = null;
      state.cartCount = 0;
      updateHeaderUI();
      showToast(data.message);
      if (isCurrent()) window.location.hash = '#/cont';
    });
  }

  function renderAuthForms() {
    const isLogin = activeTab === 'login';
    let registerAvatarData = null;

    appEl.innerHTML = `
      <section class="page-header auth-page-header">
        <a href="#/" class="back-link">Categorii</a>
        <h1 class="page-title">${isLogin ? 'Autentificare' : 'Creează cont'}</h1>
        <p class="page-subtitle">${
          isLogin
            ? 'Intră în cont pentru a salva favorite și produse în coș.'
            : 'Creează un cont cu prenumele, numele și opțional o poză de profil.'
        }</p>
      </section>
      <div class="card auth-card">
        <div class="auth-tabs" role="tablist" aria-label="Opțiuni cont">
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
            Creează cont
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
                <button type="button" class="auth-link" id="forgot-password-btn">Ai uitat parola?</button>
              </form>
            `
            : `
              <form id="register-form" class="auth-form" novalidate>
                <div class="avatar-picker">
                  <input type="file" id="register-avatar-input" class="sr-only avatar-input" accept="image/jpeg,image/png,image/webp" />
              <label for="register-avatar-input" class="avatar-upload" title="Alege poza de profil">
                <span class="sr-only">Alege poza de profil</span>
                <span id="register-avatar-preview" class="profile-avatar avatar-picker-preview" aria-hidden="true">?</span>
                <span class="avatar-upload-badge" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
                    </span>
              </label>
                  <div class="avatar-picker-controls">
                    <button type="button" id="register-avatar-remove" class="btn btn-sm btn-danger-outline" hidden>Șterge</button>
                    <p class="field-hint">Apasă pe cerc pentru a alege o poză de profil (opțional). JPG, PNG sau WebP.</p>
                  </div>
                </div>
                <div class="form-row-2col">
                  <div class="form-field">
                    <label for="register-first-name">Prenume</label>
                    <input
                      type="text"
                      id="register-first-name"
                      name="firstName"
                      autocomplete="given-name"
                      required
                      minlength="2"
                      maxlength="40"
                      placeholder="..."
                    />
                  </div>
                  <div class="form-field">
                    <label for="register-last-name">Nume</label>
                    <input
                      type="text"
                      id="register-last-name"
                      name="lastName"
                      autocomplete="family-name"
                      required
                      minlength="2"
                      maxlength="40"
                      placeholder="..."
                    />
                  </div>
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
                  Creează cont
                </button>
              </form>
            `
        }
      </div>
    `;

    addPasswordToggles(appEl);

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

    if (!isLogin) {
      bindAvatarPicker({
        inputId: 'register-avatar-input',
        previewId: 'register-avatar-preview',
        removeBtnId: 'register-avatar-remove',
        getInitial: () =>
          (String(document.getElementById('register-first-name')?.value || '?')
            .trim()
            .slice(0, 1)
            .toUpperCase() || '?'),
        onChange: (val) => {
          registerAvatarData = val;
        },
      });
    }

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

    const loginForm = document.getElementById('login-form');
    if (loginForm) {
      document.getElementById('forgot-password-btn').addEventListener('click', () => {
        renderForgotForm(document.getElementById('login-email').value.trim());
      });
      loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormError();

        const email = String(document.getElementById('login-email')?.value || '').trim();
        const password = String(document.getElementById('login-password')?.value || '');

        if (!email || !validateEmail(email)) {
          showFormError('Introdu o adresă de email validă.');
          return;
        }
        if (!password) {
          showFormError('Introdu parola.');
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Se autentifică...';
        }

        try {
          const data = await login(email, password);
          if (!isCurrent()) return;
          const greetingName = getUserFirstName(data.user);
          await completeAuth(
            data.user,
            greetingName ? `Bine ai revenit, ${greetingName}!` : 'Autentificare reușită!',
          );
        } catch (err) {
          if (!isCurrent()) return;
          if (err instanceof ApiError && err.status === 403) {
            showToast(err.message, { type: 'error' });
            renderCheckEmail(email, { justSent: false });
            return;
          }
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

        const firstName = String(document.getElementById('register-first-name')?.value || '').trim();
        const lastName = String(document.getElementById('register-last-name')?.value || '').trim();
        const email = String(document.getElementById('register-email')?.value || '').trim();
        const password = String(document.getElementById('register-password')?.value || '');

        if (firstName.length < 2) {
          showFormError('Prenumele trebuie să aibă cel puțin 2 caractere.');
          return;
        }
        if (lastName.length < 2) {
          showFormError('Numele trebuie să aibă cel puțin 2 caractere.');
          return;
        }
        if (!email || !validateEmail(email)) {
          showFormError('Introdu o adresă de email validă.');
          return;
        }
        if (password.length < 6) {
          showFormError('Parola trebuie să aibă cel puțin 6 caractere.');
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Se creează contul...';
        }

        try {
          const payload = { firstName, lastName, email, password };
          if (registerAvatarData) {
            payload.avatarData = registerAvatarData;
          }
          await register(payload);
          if (!isCurrent()) return;
          renderCheckEmail(email, { justSent: true });
        } catch (err) {
          if (!isCurrent()) return;
          if (err instanceof ApiError && err.status === 409) {
            showFormError(err.message || 'Există deja un cont cu acest email.');
          } else {
            showFormError(err?.message || 'Nu am putut crea contul. Verifică datele introduse.');
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Creează cont';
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
    attachSmartImageFallbacks,
    formatItemsCount,
    renderErrorBox,
    renderStarIcon,
  } = ctx;

  document.title = 'Favorite — MiniMall Reduceri';

  if (!state.user) {
    appEl.innerHTML = renderAuthRequiredState(
      'Favorite',
      'Magazinele, produsele și ofertele tale salvate',
      'Conectează-te pentru a vedea și gestiona lista ta de favorite.',
      escapeHtml,
    );
    return;
  }

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">Categorii</a>
      <h1 class="page-title">Favorite</h1>
      <p class="page-subtitle" id="favorites-subtitle">Se încarcă lista ta de favorite...</p>
    </section>
    <div id="favorites-content">
      <div class="stores-grid" aria-busy="true" aria-label="Se încarcă">
        <div class="skeleton-store-card"></div>
        <div class="skeleton-store-card"></div>
        <div class="skeleton-store-card"></div>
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
          'Magazinele, produsele și ofertele tale salvate',
          'Sesiunea a expirat. Conectează-te din nou pentru a vedea favoritele.',
          escapeHtml,
        );
        return;
      }
      const subtitleEl = document.getElementById('favorites-subtitle');
      if (subtitleEl) subtitleEl.textContent = '';
      const contentEl = document.getElementById('favorites-content');
      if (contentEl) {
        contentEl.innerHTML = renderErrorBox({
          message: err?.message || 'A apărut o eroare la încărcarea favoritelor.',
          retryLabel: 'Reîncearcă',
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
          ? 'Nu ai salvat încă nimic la favorite'
          : `${favStores.length} magazine · ${favProducts.length} produse · ${favFoodOffers.length} oferte mâncare`;
    }

    if (totalCount === 0) {
      contentEl.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Lista de favorite este goală</h2>
          <p class="state-text">Salvează magazinele, produsele și ofertele preferate pentru a le regăsi rapid aici.</p>
          <a href="#/" class="btn btn-primary">Descoperă categorii</a>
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
                  const safeSlug = encodeURIComponent(store.slug);
                  return `
                    <article class="card card-interactive store-card is-favorite">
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
                          <h3 class="store-name">${escapeHtml(store.name)}</h3>
                          <p class="store-meta">${escapeHtml(countText)}</p>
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
                      </div>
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
                    <article class="card product-card${item.category_slug === 'haine' ? ' is-clothing' : ''}${item.expired_at ? ' is-expired' : ''}">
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
                        ${item.expired_at ? '<span class="badge badge-expired">Ofertă expirată</span>' : ''}
                        ${hasDiscount && !item.expired_at ? `<span class="discount-badge">-${escapeHtml(Math.round(discount))}%</span>` : ''}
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
                          ${
                            item.expired_at
                              ? ''
                              : `<button
                                   type="button"
                                   class="btn btn-primary btn-sm fav-add-cart-btn"
                                   data-product-id="${escapeHtml(item.id)}"
                                   data-product-name="${escapeHtml(item.name)}"
                                 >
                                   Adaugă în coș
                                 </button>`
                          }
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
            <h2 class="section-title">Oferte de mâncare salvate <span class="section-count">${favFoodOffers.length}</span></h2>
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
                    <article class="card food-card${offer.expired_at ? ' is-expired' : ''}">
                      ${
                        safeHttpUrl(offer.image_url)
                          ? `<div class="product-media"><img src="${escapeHtml(safeHttpUrl(offer.image_url))}" alt="${escapeHtml(offer.title)}" class="product-image" loading="lazy" decoding="async" data-fallback-name="${escapeHtml(offer.title)}" /></div>`
                          : ''
                      }
                      <div class="food-card-top">
                        <div class="food-badges">
                          ${offer.expired_at ? '<span class="badge badge-expired">Ofertă expirată</span>' : ''}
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
                        <div class="food-meta-row${hasDiscount ? ' is-reduced' : ''}">
                          ${offer.old_price ? `<span class="price-old">${escapeHtml(formatRon(offer.old_price))}</span>` : ''}
                          ${priceText ? `<span class="food-price">${escapeHtml(priceText)}</span>` : ''}
                          ${expiresText ? `<span class="food-expiry">Expiră la ${escapeHtml(expiresText)}</span>` : ''}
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
    attachSmartImageFallbacks(contentEl);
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
              'Magazinele, produsele și ofertele tale salvate',
              'Sesiunea a expirat. Conectează-te din nou pentru a vedea favoritele.',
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
              'Magazinele, produsele și ofertele tale salvate',
              'Sesiunea a expirat. Conectează-te din nou pentru a vedea favoritele.',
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
          showToast(`${productName} a fost adăugat în coș.`, {
            linkHref: '#/cos',
            linkText: 'Vezi coșul',
          });
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            appEl.innerHTML = renderAuthRequiredState(
              'Favorite',
              'Magazinele, produsele și ofertele tale salvate',
              'Sesiunea a expirat. Conectează-te din nou pentru a continua.',
              escapeHtml,
            );
            return;
          }
          showToast(err?.message || 'Nu am putut adăuga produsul în coș.', { type: 'error' });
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

  document.title = 'Coș — MiniMall Reduceri';

  if (!state.user) {
    appEl.innerHTML = renderAuthRequiredState(
      'Coș',
      'Produsele selectate din catalog',
      'Conectează-te pentru a vedea și gestiona produsele din coș.',
      escapeHtml,
    );
    return;
  }

  appEl.innerHTML = `
    <section class="page-header">
      <a href="#/" class="back-link">Categorii</a>
      <h1 class="page-title">Coș</h1>
      <p class="page-subtitle" id="cart-subtitle">Se încarcă produsele din coș...</p>
    </section>
    <div id="cart-content">
      <div class="skeleton-card" style="height:140px;margin-bottom:14px;"></div>
      <div class="skeleton-card" style="height:140px;"></div>
    </div>
  `;

  function showLoggedOutCart() {
    appEl.innerHTML = renderAuthRequiredState(
      'Coș',
      'Produsele selectate din catalog',
      'Sesiunea a expirat. Conectează-te din nou pentru a vedea coșul.',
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
      if (subtitleEl) subtitleEl.textContent = 'Coșul tău este gol';
      contentEl.innerHTML = `
        <div class="state-box">
          <h2 class="state-title">Nu ai produse în coș</h2>
          <p class="state-text">Adaugă produse reduse din magazine pentru a vedea totalul.</p>
          <a href="#/" class="btn btn-primary">Descoperă categorii</a>
        </div>
      `;
      return;
    }

    const totalQty = Number(summary.totalQuantity) || 0;
    if (subtitleEl) {
      const expiredCount = items.filter((item) => item.expired_at).length;
      const expiredText = expiredCount > 0 ? ` · ${expiredCount === 1 ? '1 ofertă expirată' : `${expiredCount} oferte expirate`}` : '';
      subtitleEl.textContent = (totalQty === 1 ? '1 produs în coș' : `${totalQty} produse în coș`) + expiredText;
    }

    const rowsMarkup = items
      .map((item) => {
        const productId = item.product_id ?? item.id;
        const qty = Number(item.quantity) || 1;
        const imageUrl = safeHttpUrl(item.image_url);
        const productUrl = safeHttpUrl(item.product_url) || safeHttpUrl(item.official_url);
        const lineTotalText = formatRon(item.line_total);
        const lineOriginalText =
          Number(item.line_original_total) > Number(item.line_total)
            ? formatRon(item.line_original_total)
            : '';

        return `
          <article class="card cart-item${item.expired_at ? ' is-expired' : ''}" data-product-id="${escapeHtml(productId)}">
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
                </div>
                <div class="cart-item-totals">
                  ${
                    item.expired_at
                      ? '<span class="badge badge-expired">Ofertă expirată</span>'
                      : `${lineOriginalText ? `<span class="price-old">${escapeHtml(lineOriginalText)}</span>` : ''}
                         <span class="cart-line-total">${escapeHtml(lineTotalText)}</span>`
                  }
                </div>
              </div>
              <div class="cart-item-actions">
                <div class="qty-control"${item.expired_at ? ' hidden' : ''} role="group" aria-label="Cantitate pentru ${escapeHtml(item.name)}">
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
                    aria-label="Crește cantitatea pentru ${escapeHtml(item.name)}"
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
                    aria-label="Șterge ${escapeHtml(item.name)} din coș"
                  >
                    ${renderTrashIcon()}
                    <span>Șterge</span>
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
    const savings = Number(summary.totalSavings) || 0;
    const savingsPercent = Math.round((savings / Number(summary.totalOriginalPrice)) * 100);

    contentEl.innerHTML = `
      <div class="cart-layout">
        <div class="cart-items-list">
          ${rowsMarkup}
        </div>
        <aside class="card cart-summary" aria-label="Sumar coș">
          <h2 class="summary-title">Sumar coș</h2>
          <dl class="summary-rows">
            ${
              savings > 0
                ? `<div class="summary-row">
                     <dt>Preț inițial</dt>
                     <dd>${escapeHtml(totalOriginalText)}</dd>
                   </div>
                   <div class="summary-row summary-row-savings">
                     <dt>Economisești</dt>
                     <dd>${escapeHtml(formatRon(savings))} (${savingsPercent}%)</dd>
                   </div>`
                : ''
            }
            <div class="summary-row summary-row-total">
              <dt>Total de plată</dt>
              <dd>${escapeHtml(totalPriceText)}</dd>
            </div>
          </dl>
          <p class="summary-note">MiniMall Reduceri este un catalog de reduceri și nu procesează plăți sau comenzi (checkout).</p>
          <button type="button" class="btn btn-danger-outline btn-block" id="clear-cart-btn">
            Golește coșul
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
            showToast('Produsul a fost șters din coș.');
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
          showToast(`${productName} a fost șters din coș.`);
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            handleUnauthorized();
            showLoggedOutCart();
            return;
          }
          showToast(err?.message || 'Nu am putut șterge produsul din coș.', { type: 'error' });
          setRowDisabled(rowEl, false);
        }
      });
    }

    const clearBtn = document.getElementById('clear-cart-btn');
    clearBtn?.addEventListener('click', async () => {
      if (!window.confirm('Sigur vrei să golești tot coșul?')) {
        return;
      }
      clearBtn.disabled = true;
      clearBtn.textContent = 'Se golește...';
      try {
        const data = await clearCart();
        if (!isCurrent()) return;
        applyCartResponse(data);
        showToast('Coșul a fost golit.');
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
          showLoggedOutCart();
          return;
        }
        showToast(err?.message || 'Nu am putut goli coșul.', { type: 'error' });
        clearBtn.disabled = false;
        clearBtn.textContent = 'Golește coșul';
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
        message: err?.message || 'A apărut o eroare la încărcarea coșului.',
        retryLabel: 'Reîncearcă',
      });
      document.getElementById('retry-btn')?.addEventListener('click', () => renderCartPage(ctx));
    }
  }
}