// The better-auth client for the app (01-BACKEND-CONTRACT.md "Mobile auth"). The session cookie lives in SecureStore
// under the "storelah" prefix; Google sign-in opens the system browser and returns to storelah://. Never import the
// server's src/lib/auth.ts or the better-auth root here: that would pull the server into the bundle.
import { expoClient } from "@better-auth/expo/client";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";

import { API_URL } from "../api/config";

export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({ scheme: "storelah", storagePrefix: "storelah", storage: SecureStore }),
    // The server's extra user columns (src/lib/auth.ts `user.additionalFields`), none writable from the client.
    inferAdditionalFields({
      user: {
        role: { type: "string", required: false, input: false },
        prereleaseAt: { type: "date", required: false, input: false },
        tenantId: { type: "string", required: false, input: false },
        aiConsentAt: { type: "date", required: false, input: false },
        tourSeenAt: { type: "date", required: false, input: false },
        expensesOfferedAt: { type: "date", required: false, input: false },
      },
    }),
  ],
});
