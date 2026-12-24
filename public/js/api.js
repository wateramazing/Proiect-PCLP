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
      'Nu am putut contacta serverul. Verifica conexiunea la internet si incearca din nou.',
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

export async function getMe() {
  return apiRequest('/api/auth/me');
}

export async function getCart() {
  return apiRequest('/api/cart');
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
