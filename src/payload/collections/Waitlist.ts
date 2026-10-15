import type { CollectionConfig } from "payload";

/**
 * Everyone who joined the waitlist on the landing page: the single list of them, in the Payload admin
 * (/admin/collections/waitlist). POST /api/waitlist writes here through the app's owner connection
 * (src/lib/waitlist.ts, table payload.waitlist), so the landing page never loads Payload itself.
 *
 * Admins only: there is no public read or write. An address is stored trimmed and lower-cased, once.
 * `confirmationSentAt` is set when the "You're on the waitlist" email went out (Resend); `confirmationError` keeps the
 * last failure. Unsubscribing (the email's link or Gmail's one-click button) deletes the row; `unsubscribedAt` is only
 * set on rows unsubscribed before that, which get no further email and are cleared by joining again. `ipHash` is a salted hash of the caller's IP (never the raw address), kept only to spot abuse.
 */
export const Waitlist: CollectionConfig = {
  slug: "waitlist",
  labels: { singular: "Waitlist entry", plural: "Waitlist" },
  defaultSort: "-joinedAt",
  admin: {
    useAsTitle: "email",
    defaultColumns: ["email", "joinedAt", "confirmationSentAt", "unsubscribedAt", "source"],
    listSearchableFields: ["email"],
    description: "Everyone who joined the waitlist on the landing page, newest first. Sent = the confirmation email went out.",
  },
  access: {
    read: ({ req }) => !!req.user,
    create: ({ req }) => !!req.user,
    update: ({ req }) => !!req.user,
    delete: ({ req }) => !!req.user,
  },
  fields: [
    {
      name: "email",
      type: "email",
      required: true,
      unique: true,
      index: true,
      hooks: { beforeValidate: [({ value }) => (typeof value === "string" ? value.trim().toLowerCase() : value)] },
    },
    { name: "source", type: "text", admin: { description: "Where they joined, e.g. landing-hero." } },
    {
      name: "joinedAt",
      label: "Joined",
      type: "date",
      required: true,
      index: true,
      defaultValue: () => new Date().toISOString(),
      admin: { date: { pickerAppearance: "dayAndTime" } },
    },
    {
      name: "confirmationSentAt",
      label: "Confirmation sent",
      type: "date",
      admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" }, description: "Empty until the confirmation email was accepted by Resend." },
    },
    { name: "confirmationError", label: "Last send error", type: "text", admin: { readOnly: true } },
    {
      name: "unsubscribedAt",
      label: "Unsubscribed",
      type: "date",
      index: true,
      admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" }, description: "Set when they unsubscribed from the email. Do not email them again." },
    },
    { name: "userAgent", type: "text", admin: { readOnly: true, position: "sidebar" } },
    { name: "ipHash", label: "IP hash", type: "text", admin: { readOnly: true, position: "sidebar", description: "Salted hash, to spot abuse. The IP itself is never stored." } },
  ],
};
