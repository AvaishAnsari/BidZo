const rawBase: string =
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  'http://localhost:8000/api';

const cleanBase = rawBase.replace(/\/+$/, '');
export const API_BASE_URL: string = cleanBase.endsWith('/api') ? cleanBase : `${cleanBase}/api`;

export const API_ROOT_URL: string =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.VITE_API_BASE_URL ? import.meta.env.VITE_API_BASE_URL.replace(/\/api\/?$/, '') : 'http://localhost:8000');

export const AUTH_SESSION_EXPIRED_EVENT = 'auth:session-expired';

let refreshInFlight: Promise<string | null> | null = null;

function readStoredAccessToken(): string | null {
  return (
    localStorage.getItem('access_token') ||
    localStorage.getItem('token') ||
    sessionStorage.getItem('token')
  );
}

/**
 * Clears all stored authentication artifacts and notifies listeners (e.g. AuthContext).
 */
export function clearStoredAuthSession(): void {
  localStorage.removeItem('user');
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('token');
  localStorage.removeItem('isAuthenticated');
  sessionStorage.removeItem('token');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AUTH_SESSION_EXPIRED_EVENT));
  }
}

/**
 * Decodes a JWT payload and checks whether it is expired (with an optional buffer).
 */
export function isJwtExpired(token: string, bufferSeconds = 30): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    if (typeof payload.exp !== 'number') return false;
    return Date.now() >= (payload.exp - bufferSeconds) * 1000;
  } catch {
    return true;
  }
}

/**
 * Attempts to refresh the access token using the stored refresh_token.
 * Deduplicates concurrent refresh calls and clears stale session state on failure.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const refreshToken = localStorage.getItem('refresh_token');
    if (!refreshToken || isJwtExpired(refreshToken, 0)) {
      clearStoredAuthSession();
      return null;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });

      if (!res.ok) {
        clearStoredAuthSession();
        return null;
      }

      const data = await res.json();
      if (!data?.access) {
        clearStoredAuthSession();
        return null;
      }

      localStorage.setItem('access_token', data.access);
      if (data.refresh) {
        localStorage.setItem('refresh_token', data.refresh);
      }
      return data.access as string;
    } catch {
      // Do not wipe tokens on transient offline/network error
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Returns a valid (non-expired) access token, refreshing it automatically if needed.
 */
export async function getValidAccessToken(): Promise<string | null> {
  const token = readStoredAccessToken();
  if (!token) return null;
  if (!isJwtExpired(token, 30)) {
    return token;
  }
  return refreshAccessToken();
}

export function getAuthHeaders(): Record<string, string> {
  const token = readStoredAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

export interface AuthFetchOptions {
  /**
   * When true, if no valid token is available or refresh fails on a 401,
   * retry the request without an Authorization header so public endpoints still succeed.
   */
  optionalAuth?: boolean;
}

/**
 * Wrapper around fetch that attaches a fresh JWT Bearer token, proactively refreshes
 * expired tokens, and retries once on 401 responses.
 */
export async function authFetch(
  url: string,
  options: RequestInit = {},
  config: AuthFetchOptions = {}
): Promise<Response> {
  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(options.headers || {});
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    } else {
      headers.delete('Authorization');
    }
    return headers;
  };

  const token = await getValidAccessToken();
  let response = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
  });

  if (response.status === 401 && token) {
    const refreshedToken = await refreshAccessToken();
    if (refreshedToken) {
      response = await fetch(url, {
        ...options,
        headers: buildHeaders(refreshedToken),
      });
    } else {
      clearStoredAuthSession();
      if (config.optionalAuth) {
        response = await fetch(url, {
          ...options,
          headers: buildHeaders(null),
        });
      }
    }
  } else if (response.status === 401 && !token && config.optionalAuth) {
    response = await fetch(url, {
      ...options,
      headers: buildHeaders(null),
    });
  }

  return response;
}
