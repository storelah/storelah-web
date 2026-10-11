import type { CollectionConfig } from "payload";
import { invalidatePositions } from "@/lib/positions-cache";

/**
 * Open roles for the landing page's "We're hiring" section (src/lib/positions.ts reads them as payload.positions and
 * its two array tables). Admins edit them here; visitors only ever see published ones. Seeded by
 * scripts/positions-seed.ts, which never overwrites a role an admin has already saved.
 */
export const Positions: CollectionConfig = {
  slug: "positions",
  labels: { singular: "Position", plural: "Positions (hiring)" },
  admin: {
    useAsTitle: "title",
    defaultColumns: ["title", "slug", "order", "published"],
    description: "Roles shown in the landing page's \"We're hiring\" section, published ones only, lowest order first. Changes show within a few seconds.",
  },
  // A saved or deleted role shows on the landing page on its next render, not after the cache expires.
  hooks: {
    afterChange: [() => invalidatePositions()],
    afterDelete: [() => invalidatePositions()],
  },
  access: {
    // Admins see every role; anyone else (the REST API is behind the sign-in gate anyway) only published ones.
    read: ({ req }) => (req.user ? true : { published: { equals: true } }),
    create: ({ req }) => !!req.user,
    update: ({ req }) => !!req.user,
    delete: ({ req }) => !!req.user,
  },
  fields: [
    { name: "title", type: "text", required: true },
    { name: "slug", type: "text", required: true, unique: true, index: true, admin: { description: "Stable id, e.g. ai-engineer. Lower case and dashes." } },
    {
      type: "row",
      fields: [
        { name: "order", type: "number", defaultValue: 0, admin: { description: "Lowest first." } },
        { name: "published", type: "checkbox", defaultValue: true },
      ],
    },
    { name: "summary", type: "text", maxLength: 160, admin: { description: "One line under the title. Optional." } },
    {
      name: "requirements",
      label: "What we're looking for",
      type: "array",
      labels: { singular: "Requirement", plural: "Requirements" },
      fields: [{ name: "item", type: "text", required: true }],
    },
    {
      name: "tools",
      label: "Tools and things you understand",
      type: "array",
      labels: { singular: "Tool", plural: "Tools" },
      fields: [{ name: "item", type: "text", required: true }],
    },
  ],
};
