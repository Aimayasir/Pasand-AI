/**
 * API Client with automatic CSRF token management (reading recs_csrf cookie) and JSON handling.
 */

let cachedCsrfToken = null;
let firstApiCompleted = false;

function emitServerWaking(waking) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pasand:server-waking', { detail: { waking } }));
  }
}

function readCookie(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : '';
}

export async function getCsrfToken() {
  const cookieToken = readCookie('recs_csrf');
  if (cookieToken) {
    cachedCsrfToken = cookieToken;
    return cookieToken;
  }
  if (cachedCsrfToken) return cachedCsrfToken;
  try {
    const res = await fetch('/api/auth/csrf', { credentials: 'include' });
    if (res.ok) {
      const data = await res.json();
      cachedCsrfToken = data.csrfToken;
      return cachedCsrfToken;
    }
  } catch {
    // ignore
  }
  return '';
}

export async function apiRequest(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  // Attach CSRF token on mutating requests
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrfToken = await getCsrfToken();
    if (csrfToken) {
      headers['x-csrf-token'] = csrfToken;
    }
  }

  let coldStartTimer = null;
  let wokeBannerShown = false;
  if (!firstApiCompleted && typeof window !== 'undefined') {
    coldStartTimer = window.setTimeout(() => {
      wokeBannerShown = true;
      emitServerWaking(true);
    }, 3000);
  }

  let response;
  try {
    response = await fetch(endpoint, {
      ...options,
      method,
      headers,
      credentials: 'include',
    });
  } finally {
    if (coldStartTimer) window.clearTimeout(coldStartTimer);
    firstApiCompleted = true;
    if (wokeBannerShown) emitServerWaking(false);
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const error = new Error(
      (data && data.error) || (data && data.message) || `HTTP error ${response.status}`
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export function clearCsrfCache() {
  cachedCsrfToken = null;
}
