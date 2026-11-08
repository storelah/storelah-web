"use client";

/**
 * The app page's one way of moving: the table, its search, filters and order all live in the URL, so the server renders
 * (and queries for) only what's asked, and a reload keeps it. `go` replaces the URL in a transition; `pending` is true
 * until the server's new render is in, for the table to dim meanwhile.
 */
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useTransition, type ReactNode } from "react";

type DataNav = { pending: boolean; go: (params: URLSearchParams) => void };

const Nav = createContext<DataNav | null>(null);

export function DataNavProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  function go(params: URLSearchParams) {
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }
  return <Nav.Provider value={{ pending, go }}>{children}</Nav.Provider>;
}

export function useDataNav(): DataNav {
  const nav = useContext(Nav);
  if (!nav) throw new Error("useDataNav needs a DataNavProvider");
  return nav;
}
