export class ApiError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;
  public readonly currentVersion?: number;
  public readonly current?: unknown;

  constructor(
    message: string,
    status: number,
    code = 'ERROR',
    details?: unknown,
    currentVersion?: number,
    current?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.currentVersion = currentVersion;
    this.current = current;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export async function performRefresh(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!res.ok) {
        setAccessToken(null);
        return null;
      }

      const data = await res.json();
      const newToken = data.accessToken || null;
      setAccessToken(newToken);
      return newToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  let res = await fetch(path, {
    ...options,
    headers,
  });

  // Handle 401 with single-flight refresh and replay
  if (
    res.status === 401 &&
    !path.includes('/api/auth/login') &&
    !path.includes('/api/auth/select-org') &&
    !path.includes('/api/auth/signup') &&
    !path.includes('/api/auth/refresh')
  ) {
    const newToken = await performRefresh();
    if (newToken) {
      headers['Authorization'] = `Bearer ${newToken}`;
      res = await fetch(path, {
        ...options,
        headers,
      });
    } else {
      // Refresh failed -> redirect to login preserving current path
      if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/signup') && window.location.pathname !== '/') {
        window.location.href = `/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      }
    }
  }

  if (res.status === 204) {
    return {} as T;
  }

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    const errorData = json.error || {};
    throw new ApiError(
      errorData.message || `Request failed with status ${res.status}`,
      res.status,
      errorData.code || 'UNKNOWN_ERROR',
      errorData.details,
      errorData.currentVersion,
      errorData.current
    );
  }

  return json as T;
}
