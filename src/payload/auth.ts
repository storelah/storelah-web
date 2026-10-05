/**
 * How the Payload admin knows who is signing in: there is no Payload login. A request is an admin when it carries a
 * Better Auth session (the app's own Google sign-in) whose user is admitted and has role "admin" in auth_users,
 * read fresh from the database on every request, so revoking an admin (pnpm admin:grant <email> --revoke) takes
 * effect at once. While a simulate-account cookie is present the admin area stays closed, as before.
 * The matching row in Payload's "admins" collection is created on first visit; it only carries the name and email.
 */
import { eq } from "drizzle-orm";
import type { AuthStrategy } from "payload";
import { auth } from "@/lib/auth";
import { SIMULATE_COOKIE } from "@/lib/admin/simulation-token";
import { db } from "@/lib/db/client";
import * as t from "@/lib/db/schema";

export const ADMINS = "admins";

export const betterAuthStrategy: AuthStrategy = {
  name: "better-auth",
  authenticate: async ({ headers, payload }) => {
    if ((headers.get("cookie") ?? "").includes(`${SIMULATE_COOKIE}=`)) return { user: null };
    const session = await auth.api.getSession({ headers }).catch(() => null);
    if (!session) return { user: null };
    const [me] = await db
      .select({ role: t.authUsers.role, admitted: t.authUsers.prereleaseAt, name: t.authUsers.name, email: t.authUsers.email })
      .from(t.authUsers)
      .where(eq(t.authUsers.id, session.user.id))
      .limit(1);
    if (!me || me.role !== "admin" || !me.admitted) return { user: null };

    const found = await payload.find({ collection: ADMINS, where: { appUserId: { equals: session.user.id } }, limit: 1, depth: 0, overrideAccess: true });
    const doc =
      found.docs[0] ??
      (await payload.create({ collection: ADMINS, data: { appUserId: session.user.id, email: me.email, name: me.name }, overrideAccess: true }));
    return { user: { ...doc, collection: ADMINS } };
  },
};
