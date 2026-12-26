export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest(url, options = {}) {
  const fetchOptions = {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  };

  let response;
  try {
    response = await fetch(url, fetchOptions);
  } catch {
    throw new ApiError(
      'Nu am putut contacta serverul. Verifică conexiunea la internet și încearcă din nou.',
      0,
    );
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const serverMessage =
      data && typeof data.error === 'string' && data.error.trim() !== ''
        ? data.error
        : `Eroare la server (cod ${response.status}).`;
    throw new ApiError(serverMessage, response.status);
  }

  return data;
}

export async function getCategories() {
  return apiRequest('/api/categories');
}

export async function getStores(categorySlug) {
  const query = categorySlug ? `?category=${encodeURIComponent(categorySlug)}` : '';
  return apiRequest(`/api/stores${query}`);
}

export function toQuery(params = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(params || {})) {
    // o lista devine parametru repetat
    for (const entry of [rawValue].flat()) {
      const value = String(entry ?? '').trim();
      if (value !== '' && value.toLowerCase() !== 'toate') {
        searchParams.append(key, value);
      }
    }
  }
  const query = searchParams.toString();
  return query ? `?${query}` : '';
}

export async function getStoreItems(slug, params) {
  return apiRequest(`/api/stores/${encodeURIComponent(slug)}/items${toQuery(params)}`);
}

export async function getProducts(params) {
  return apiRequest(`/api/products${toQuery(params)}`);
}

export async function getHighlights() {
  return apiRequest('/api/highlights');
}

export async function getMe() {
  return apiRequest('/api/auth/me');
}

export async function register(payload) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyEmail(token, password) {
  return apiRequest('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
}

export async function resendVerification(email) {
  return apiRequest('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function forgotPassword(email) {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(token, newPassword) {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
}

export async function updateProfile(payload) {
  return apiRequest('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function changePassword(currentPassword, newPassword) {
  return apiRequest('/api/auth/password', {
    method: 'PATCH',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function deleteAccount(password) {
  return apiRequest('/api/auth/account', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

export async function login(email, password) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function logout() {
  return apiRequest('/api/auth/logout', {
    method: 'POST',
  });
}

export async function getCart() {
  return apiRequest('/api/cart');
}

export async function addToCart(productId, quantity = 1) {
  return apiRequest('/api/cart', {
    method: 'POST',
    body: JSON.stringify({ productId, quantity }),
  });
}

export async function updateCartItem(productId, quantity) {
  return apiRequest(`/api/cart/${encodeURIComponent(productId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export async function removeFromCart(productId) {
  return apiRequest(`/api/cart/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
}

export async function clearCart() {
  return apiRequest('/api/cart', {
    method: 'DELETE',
  });
}

export async function getFavoriteStores() {
  return apiRequest('/api/favorites/stores');
}

export async function addFavoriteStore(storeId) {
  return apiRequest('/api/favorites/stores', {
    method: 'POST',
    body: JSON.stringify({ storeId }),
  });
}

export async function removeFavoriteStore(storeId) {
  return apiRequest(`/api/favorites/stores/${encodeURIComponent(storeId)}`, {
    method: 'DELETE',
  });
}

export async function getFavoriteItems() {
  return apiRequest('/api/favorites/items');
}

export async function addFavoriteItem(itemType, itemId) {
  return apiRequest('/api/favorites/items', {
    method: 'POST',
    body: JSON.stringify({ itemType, itemId }),
  });
}

export async function removeFavoriteItem(itemType, itemId) {
  return apiRequest(
    `/api/favorites/items/${encodeURIComponent(itemType)}/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
    },
  );
}