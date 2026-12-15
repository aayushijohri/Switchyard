/**
 * Sanitizes post-login `returnTo` query redirects so only safe same-origin relative
 * application paths can be navigated to (rejects `https://...`, `//evil.com`, `/\evil.com`,
 * control characters, and `javascript:`/`data:` URIs).
 */
export function sanitizeReturnToPath(
  rawReturnTo: string | null | undefined,
  fallback = '/app'
): string {
  if (!rawReturnTo) return fallback;

  let decoded = rawReturnTo;
  try {
    decoded = decodeURIComponent(rawReturnTo);
  } catch {
    return fallback;
  }

  const trimmed = decoded.trim();
  if (!trimmed.startsWith('/')) return fallback;
  // Block protocol-relative URLs (`//evil.com`), backslash tricks (`/\evil.com`), or CR/LF injection
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || /[\r\n]/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
