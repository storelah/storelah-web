/** Small helpers the /api/templates route handlers share. */
import { NextResponse } from "next/server";
import { TEMPLATE_GONE, type TemplateResult } from "./templates";

/** Template and app slugs: lowercase words joined by hyphens. */
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });
export const notFound = () => NextResponse.json({ error: TEMPLATE_GONE }, { status: 404 });

/** A failed TemplateResult as its response: { error, errors, slug? } with the result's status. */
export function failure(result: Extract<TemplateResult<unknown>, { ok: false }>) {
  return NextResponse.json({ error: result.errors[0] ?? "Failed", errors: result.errors, ...(result.slug ? { slug: result.slug } : {}) }, { status: result.status });
}
