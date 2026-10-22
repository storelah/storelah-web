/**
 * The caller's address for a per-IP limit, from a request's headers (`header` reads one by name): x-real-ip when the
 * platform sets it, else the LAST x-forwarded-for hop (the one the platform's proxy appends; the first hop is whatever
 * the client sent, so keying on it could be spoofed). "unknown" when neither is there.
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
