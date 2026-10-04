import type { ReactNode } from "react";
import { PageTitle } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import { AdminTabs } from "./AdminTabs";

export const dynamic = "force-dynamic";

/** The admin area: users (with simulate account), usage and cost, model prices. Admins only; a 404 for anyone else. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdminPage();
  return (
    <div className="space-y-8">
      <PageTitle sub="Users, what they spend on models, and what each model costs.">Admin</PageTitle>
      <AdminTabs />
      {children}
    </div>
  );
}
