// Following one accepted capture over GET /api/captures/:id/events (the queue's `follow`): each event's data is a
// CaptureView. The stream is not reconnected here: a dropped connection is reported as "reconnecting", so the queue
// waits STREAM_SILENCE_MS and then polls with pollDelay; a refused stream or one the server ended is closed for good.
import { routes } from "@storelah/shared/api/routes";
import type { CaptureQueueDeps } from "@storelah/shared/capture/queue-core";

import { openSse } from "@/lib/api/sse";

export const followCapture: CaptureQueueDeps["follow"] = {
  open(captureId, on) {
    const conn = openSse(routes.captureEvents(captureId), {
      onEvent: (e) => {
        if (e.data) on.message(e.data);
      },
      onError: (err) => on.error(err.status !== 0),
      onEnd: () => on.error(true),
    });
    return () => conn.close();
  },
};
