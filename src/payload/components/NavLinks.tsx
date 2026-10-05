import Link from "next/link";

/** The app's admin pages in Payload's sidebar, after its collections (Models & prices). */
export function NavLinks() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem", marginTop: "1rem" }}>
      <Link href="/admin" className="nav__link">
        Users
      </Link>
      <Link href="/admin/usage" className="nav__link">
        Usage
      </Link>
      <Link href="/" className="nav__link">
        ← Back to the app
      </Link>
    </div>
  );
}
