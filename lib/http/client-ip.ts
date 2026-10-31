/**
 * Trusted client IP for auth abuse controls (Vercel / reverse proxy).
 *
 * On Vercel, `x-forwarded-for` is set by the platform. The leftmost entry is
 * the originating client. We do not invent additional untrusted header parsing.
 * Local/dev without a proxy falls back to "unknown" (shared bucket).
 */

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);

  return "unknown";
}
