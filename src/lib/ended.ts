/**
 * What the routes of a feature that has ended answer (docs/architecture/template-foundation.md, "Expenses only"): a
 * plain sentence, for everyone, so an older phone build shows words instead of breaking. 410 Gone, which the phone's
 * error map shows as a message (packages/shared/src/api/errors.ts), in the `{ error, errors }` shape every route it
 * reaches answers with.
 */
import { NextResponse } from "next/server";

/** POST /api/templates, /api/templates/[slug]/publish and /unpublish. */
export const PUBLISHING_ENDED = "Publishing templates has ended. Storelah offers only its own verified templates.";

/** /api/build, /api/conversations, /api/models, /api/apps/generate and /api/apps/[slug]/views/design. */
export const BUILD_ENDED = "Building an app by chat has ended. Start from a template.";

export const ended = (error: string) => NextResponse.json({ error, errors: [error] }, { status: 410 });
