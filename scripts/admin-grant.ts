/**
 * Grants or revokes the admin role (auth_users.role). The only way to make an admin: no route or UI can, so a
 * compromised session cannot promote itself. Usage: pnpm admin:grant <email> [--revoke]
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

async function main() {
  const [email, flag] = process.argv.slice(2);
  if (!email) throw new Error("Usage: pnpm admin:grant <email> [--revoke]");
  const role = flag === "--revoke" ? "user" : "admin";
  const rows = await db.update(t.authUsers).set({ role, updatedAt: new Date() }).where(eq(t.authUsers.email, email.trim().toLowerCase())).returning({ email: t.authUsers.email });
  if (rows.length === 0) throw new Error(`No user with email ${email}. They must sign in once first.`);
  console.log(`${rows[0].email} is now ${role === "admin" ? "an admin" : "a regular user"}.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
