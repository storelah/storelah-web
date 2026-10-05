import type { CollectionConfig } from "payload";
import { ADMINS, betterAuthStrategy } from "../auth";

/**
 * The people allowed into the admin dashboard, as Payload sees them. Not a login: the only way in is an admin's Better
 * Auth session (src/payload/auth.ts), and the only way to become one is pnpm admin:grant. Rows are created on an
 * admin's first visit and are never edited or created by hand.
 */
export const Admins: CollectionConfig = {
  slug: ADMINS,
  auth: { disableLocalStrategy: true, strategies: [betterAuthStrategy] },
  admin: { useAsTitle: "email", hidden: true },
  access: {
    read: ({ req }) => !!req.user,
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  fields: [
    { name: "appUserId", type: "text", required: true, unique: true, index: true },
    { name: "email", type: "email", required: true },
    { name: "name", type: "text" },
  ],
};
