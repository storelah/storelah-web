/**
 * Live capture updates, in process: the capture job publishes each step, the transcript and the final view of a
 * capture here, and GET /api/captures/:id/events (Server-Sent Events) forwards them to the browser that follows it,
 * so the card moves the moment the server does instead of on the next poll.
 *
 *   job (capture-jobs.ts) ── stage / transcript / final ──▶ this bus (keyed by capture id) ──▶ the events route ──▶ card
 *
 * One process only: a browser connected to another replica hears nothing from here. That is covered twice: the
 * events route re-reads the row every few seconds on its own, and the browser falls back to polling when the stream
 * says nothing. (Railway runs one replica today: railway.json sets no numReplicas.) Kept on globalThis so a dev hot
 * reload of the route and of the job share one bus.
 */
import { EventEmitter } from "node:events";
import type { CaptureStage, CaptureStageDetail } from "@/lib/db/schema";
import type { CaptureView } from "./capture-jobs";

export type CaptureEvent =
  | { type: "stage"; stage: CaptureStage; stageDetail: CaptureStageDetail | null }
  | { type: "transcript"; transcript: string }
  | { type: "final"; view: CaptureView };

const g = globalThis as unknown as { captureBus?: EventEmitter };
const bus = (g.captureBus ??= (() => {
  const e = new EventEmitter();
  // One listener per open stream; there is no sensible cap.
  e.setMaxListeners(0);
  return e;
})());

/** Sends an update to whoever follows this capture in this process. Never throws. */
export function publishCapture(id: string, event: CaptureEvent): void {
  try {
    bus.emit(id, event);
  } catch (e) {
    console.warn(`capture ${id}: live update not delivered: ${(e as Error).message}`);
  }
}

/** Follows one capture's updates; returns the unsubscribe. */
export function subscribeCapture(id: string, listener: (event: CaptureEvent) => void): () => void {
  bus.on(id, listener);
  return () => void bus.off(id, listener);
}

/** Someone in this process follows this capture: worth reading its final view for them. */
export const hasCaptureFollowers = (id: string) => bus.listenerCount(id) > 0;
