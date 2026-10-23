import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

/**
 * The auth client of the connect pages (src/app/(marketing)/connect). oauthProviderClient() adds the page's signed
 * OAuth query (oauth_query) to every POST it makes, so a Google sign-in started on /connect carries the authorization
 * through Google's redirect and Better Auth resumes it (on to the consent page, or back to the AI app) once the session
 * is set. Same origin as the app, so no baseURL is needed.
 */
export const connectAuthClient = createAuthClient({ plugins: [oauthProviderClient()] });
