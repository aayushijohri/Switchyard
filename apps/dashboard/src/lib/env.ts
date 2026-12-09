/// <reference types="vite/client" />

function parseOptionalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return trimmed.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function resolveDemoUrl(env: { DEV?: boolean; PROD?: boolean; VITE_DEMO_URL?: string }): string | null {
  const configured = parseOptionalHttpUrl(env.VITE_DEMO_URL);
  if (configured) {
    if (env.PROD && (configured.includes('localhost') || configured.includes('127.0.0.1'))) {
      return null;
    }
    return configured;
  }
  return env.DEV ? 'http://localhost:3001' : null;
}

export function resolveSdkApiBaseUrl(
  env: { DEV?: boolean; PROD?: boolean; VITE_API_URL?: string },
  windowOrigin?: string
): string {
  const configured = parseOptionalHttpUrl(env.VITE_API_URL);
  if (configured && !(env.PROD && (configured.includes('localhost') || configured.includes('127.0.0.1')))) {
    return configured;
  }
  if (env.PROD && windowOrigin) {
    return windowOrigin.replace(/\/+$/, '');
  }
  return env.DEV ? 'http://localhost:4000' : 'https://api.switchyard.example';
}

export const DEMO_URL = resolveDemoUrl(import.meta.env);
export const SDK_API_BASE_URL = resolveSdkApiBaseUrl(
  import.meta.env,
  typeof window !== 'undefined' ? window.location.origin : undefined
);
