/**
 * API Client with automatic CSRF token management (reading recs_csrf cookie) and mobile Bearer/Refresh support.
 */
import {
  clearMobileTokens,
  getMobileAccessToken,
  getMobileRefreshToken,
  isNativeApp,
  resolveApiUrl,
  saveMobileTokens,
} from './nativeService';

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
    const res = await fetch(resolveApiUrl('/api/auth/csrf'), { credentials: 'include' });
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

async function tryRefreshMobileToken() {
  const refreshToken = await getMobileRefreshToken();
  if (!refreshToken) return '';
  try {
    const res = await fetch(resolveApiUrl('/api/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client': 'mobile' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      await clearMobileTokens();
      return '';
    }
    const data = await res.json();
    if (data?.accessToken || data?.token) {
      await saveMobileTokens({
        accessToken: data.accessToken || data.token,
        refreshToken: data.refreshToken || refreshToken,
      });
      return data.accessToken || data.token;
    }
  } catch {
    // ignore
  }
  return '';
}

export async function apiRequest(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const native = isNativeApp();
  const headers = {
    'Content-Type': 'application/json',
    ...(native ? { 'X-Client': 'mobile' } : {}),
    ...(options.headers || {}),
  };

  if (native) {
    const token = await getMobileAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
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

  const targetUrl = resolveApiUrl(endpoint);
  let response;
  try {
    response = await fetch(targetUrl, {
      ...options,
      method,
      headers,
      credentials: native ? 'omit' : 'include',
    });
    if (native && response.status === 401 && !endpoint.includes('/api/auth/refresh') && !endpoint.includes('/api/auth/login')) {
      const nextToken = await tryRefreshMobileToken();
      if (nextToken) {
        headers.Authorization = `Bearer ${nextToken}`;
        response = await fetch(targetUrl, {
          ...options,
          method,
          headers,
          credentials: 'omit',
        });
      }
    }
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
