/**
 * Backend REST API Client
 * Uses relative /api routes served by Express (or VITE_API_BASE_URL if overridden).
 * Auth tokens are held strictly in memory (never localStorage/sessionStorage),
 * paired with HttpOnly session cookies for reload persistence.
 */

function resolveApiBaseUrl() {
  const configured = (import.meta.env.VITE_API_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!configured) {
    return '/api';
  }
  if (
    typeof window !== 'undefined' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configured)
  ) {
    return '/api';
  }
  return configured;
}

export const API_BASE_URL = resolveApiBaseUrl();
export const isBackendConnected = true;

let inMemoryAuthToken = '';

export function setAuthToken(token) {
  inMemoryAuthToken = token || '';
}

export function getAuthToken() {
  return inMemoryAuthToken;
}

export async function apiRequest(endpoint, options = {}) {
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  const isCrossOrigin = /^https?:\/\//i.test(API_BASE_URL);

  const headers = {
    'X-Requested-With': 'CleanCityAI',
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(inMemoryAuthToken
      ? { Authorization: `Bearer ${inMemoryAuthToken}` }
      : {}),
    ...(options.headers || {}),
  };

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      credentials: isCrossOrigin ? 'include' : 'same-origin',
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      'Unable to reach the backend server. Please make sure the server is running and try again.'
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  }

  if (!response.ok) {
    const message =
      payload?.error ||
      payload?.message ||
      `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return payload;
}
