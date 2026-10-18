import type { AdminViewServerProps } from "payload";
import { redirect } from "next/navigation";

/**
 * Stands in for Payload's sign-in screens (login, forgot password, unauthorized). There are no Payload passwords
 * (disableLocalStrategy, src/payload/auth.ts), so Payload's own login page is only its logo: no form, no message, no
 * way back. Payload sends anyone its strategy turns away (a signed-in non-admin, an admin mid-simulation) there, while
 * the proxy only stops visitors without a session cookie. This view sends them on instead: to the landing page, as the
 * proxy does for visitors, or to the admin home when Payload already let them in (an admin who typed /admin/login).
 * It decides by Payload's own req.user, the same check the admin home passes, so it can never bounce back here.
 */
export function LeaveAdminView({ initPageResult }: AdminViewServerProps): never {
  const { req } = initPageResult;
  redirect(req.user ? req.payload.config.routes.admin : "/");
}
