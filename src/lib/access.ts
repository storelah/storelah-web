/**
 * Who may use the app. During the pre-release only "/" is public; everything
 * else needs a Google sign-in plus the pre-release code (see /api/prerelease).
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export type Access = { signedIn: false } | { signedIn: true; admitted: boolean; userId: string; name: string; email: string; image: string | null };

export async function getAccess(): Promise<Access> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return { signedIn: false };
  const u = session.user as typeof session.user & { prereleaseAt?: Date | string | null };
  return { signedIn: true, admitted: u.prereleaseAt != null, userId: u.id, name: u.name, email: u.email, image: u.image ?? null };
}

export class AccessDenied extends Error {
  constructor(readonly status: 401 | 403) {
    super(status === 401 ? "Sign in to continue." : "Enter the pre-release code to continue.");
  }
}

/** For route handlers and server code: throws AccessDenied unless signed in and admitted. */
export async function requireAccess() {
  const access = await getAccess();
  if (!access.signedIn) throw new AccessDenied(401);
  if (!access.admitted) throw new AccessDenied(403);
  return access;
}

/** For pages: sends anyone not admitted back to the public home page. */
export async function requirePageAccess(): Promise<Extract<Access, { signedIn: true }>> {
  const access = await getAccess();
  if (!access.signedIn || !access.admitted) redirect("/");
  return access;
}

/** For route handlers: a 401/403 response to return, or null when the caller may proceed. */
export async function guardApi(): Promise<NextResponse | null> {
  try {
    await requireAccess();
    return null;
  } catch (e) {
    if (e instanceof AccessDenied) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
