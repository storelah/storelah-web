/**
 * Makes sure every email in ADMIN_EMAILS (comma separated) has the admin role. Runs in Railway's pre-deploy step
 * (pnpm release), so it never fails the deploy: an email that has not signed in yet is reported and granted on a
 * later deploy, or by hand with pnpm admin:grant. It only grants; revoking stays a deliberate pnpm admin:grant
 * <email> --revoke, so removing an email from the list never demotes anyone by surprise.
 */
import "dotenv/config";
import { and, inArray, ne } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

async function main() {
  const emails = [...new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) return console.log("admin:ensure: ADMIN_EMAILS is empty, nothing to do.");
  const granted = await db
    .update(t.authUsers)
    .set({ role: "admin", updatedAt: new Date() })
    .where(and(inArray(t.authUsers.email, emails), ne(t.authUsers.role, "admin")))
    .returning({ email: t.authUsers.email });
  const existing = await db.select({ email: t.authUsers.email }).from(t.authUsers).where(inArray(t.authUsers.email, emails));
  const found = new Set(existing.map((r) => r.email));
  for (const r of granted) console.log(`admin:ensure: ${r.email} is now an admin.`);
  for (const e of emails.filter((e) => !found.has(e))) console.warn(`admin:ensure: no user with email ${e} yet. They must sign in once; the next deploy grants it.`);
}

main()
  .catch((e) => {
    // Logged, not thrown: a missing admin must never block a deploy.
    console.error("admin:ensure:", e instanceof Error ? e.message : e);
  })
  .finally(() => pool.end());
