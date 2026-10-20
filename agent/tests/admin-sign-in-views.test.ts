/**
 * The Payload admin has no passwords (disableLocalStrategy, src/payload/auth.ts), so its own login page is only a logo.
 * A signed-in non-admin who opened /admin was sent there by Payload (the proxy stops only visitors without a session
 * cookie) and was stuck. Payload's sign-in screens are now LeaveAdminView, which sends them to the landing page, or an
 * admin Payload already let in to the admin home. No database needed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AdminViewServerProps } from "payload";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { LeaveAdminView } from "@/payload/views/LeaveAdminView";

const VIEW = "/payload/views/LeaveAdminView#LeaveAdminView";

/** Where LeaveAdminView sends a request whose Payload user is `user`. */
function destination(user: object | null): string {
  const props = { initPageResult: { req: { user, payload: { config: { routes: { admin: "/admin" } } } } } } as unknown as AdminViewServerProps;
  try {
    LeaveAdminView(props);
  } catch (e) {
    assert.ok(isRedirectError(e), `expected a redirect, got ${String(e)}`);
    return getURLFromRedirectError(e);
  }
  assert.fail("LeaveAdminView rendered instead of redirecting");
}

test("someone Payload turned away (a signed-in non-admin) goes to the landing page", () => {
  assert.equal(destination(null), "/");
});

test("an admin Payload already let in goes to the admin home, never back to a sign-in screen", () => {
  assert.equal(destination({ id: 1, collection: "admins" }), "/admin");
});

test("Payload's login, forgot-password and unauthorized screens are all LeaveAdminView", () => {
  const config = readFileSync(join(process.cwd(), "src/payload.config.ts"), "utf8");
  for (const key of ["login", "forgot", "unauthorized"]) {
    assert.match(config, new RegExp(`\\b${key}: \\{ Component: "${VIEW}" \\}`), `admin.components.views.${key} must be LeaveAdminView`);
  }
  const importMap = readFileSync(join(process.cwd(), "src/app/(payload)/admin/importMap.js"), "utf8");
  assert.ok(importMap.includes(`"${VIEW}"`), "run `pnpm payload generate:importmap`: the import map lacks LeaveAdminView");
});
