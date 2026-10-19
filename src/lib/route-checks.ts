// Request-body checks that route handlers run through the shared contracts (packages/shared/src/api/contracts.ts),
// so the Expo app and the web routes agree on what is accepted (01-BACKEND-CONTRACT §4.2 #10). They live here because a
// Next 16 route file may export only its handlers. Fixture tests: agent/tests/route-contracts.test.ts.
import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { CaptureActionRequest, ComponentOrderRequest, DevicePositionBody } from "@storelah/shared/api/contracts";
import type { DevicePosition } from "@storelah/shared/location";

/** PUT /api/apps/[slug]/components/order: the 1-200 component ids (UUIDs, either case), or null when the body is not that. */
export function orderIds(body: unknown): string[] | null {
  return Value.Check(ComponentOrderRequest, body) ? body.ids : null;
}

/**
 * Only the `action` of POST /api/captures/[id], built from CaptureActionRequest's own variants. The whole union is not
 * checked: `entries` and `collectionId` keep the route's lenient normalisation (a bad value is dropped, not refused).
 */
const CaptureAction = Type.Object({ action: Type.Union(CaptureActionRequest.anyOf.map((v) => v.properties.action)) });

/** "confirm", "discard" or "locate", or null when the body has no such `action`. */
export function captureAction(body: unknown): "confirm" | "discard" | "locate" | null {
  return Value.Check(CaptureAction, body) ? body.action : null;
}

/** The device position of a "locate" body, checked whole (DevicePositionBody), or null. */
export function devicePosition(body: unknown): DevicePosition | null {
  const loc = (body as { location?: unknown } | null)?.location;
  return Value.Check(DevicePositionBody, loc) ? loc : null;
}
