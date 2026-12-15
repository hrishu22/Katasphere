/**
 * Frontend URL, redirect, and JSON-LD security helpers.
 */

/**
 * Validates that a redirect target is strictly a relative internal path
 * (prevents open redirects via //evil.com, https://evil.com, javascript:, etc.).
 */
export function sanitizeRedirectPath(
  raw: string | null | undefined,
  fallback?: string
): string | null {
  if (!raw) return fallback ?? null;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\r") ||
    trimmed.includes("\n") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  ) {
    return fallback ?? null;
  }
  return trimmed;
}

/**
 * Validates that an external link uses strictly http:// or https:// protocol
 * (prevents javascript: or data: XSS via untrusted website fields).
 */
export function sanitizeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Safely serializes JSON-LD payloads for <script type="application/ld+json">,
 * escaping `<` as `\u003c` to prevent `</script>` breakout.
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
