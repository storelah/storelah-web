/**
 * The caller's address for a per-IP limit, from a request's headers (`header` reads one by name). X-Real-IP first: it
 * is the one header Railway documents for this ("`X-Real-IP` for identifying client's remote IP",
 * https://docs.railway.com/networking/public-networking/specs-and-limits, Request Headers); X-Forwarded-For is not
 * documented there. Without it (local development, another host), the LAST x-forwarded-for hop, the one the nearest
 * proxy appended (the first hop is whatever the client sent, so keying on it could be spoofed). "unknown" when neither
 * is there.
 */
export function clientIp(header: (name: string) => string | null | undefined): string {
  const real = header("x-real-ip")?.trim();
  if (real) return real;
  return (
    header("x-forwarded-for")
      ?.split(",")
      .map((h) => h.trim())
      .filter(Boolean)
      .at(-1) || "unknown"
  );
}
