import { createAuthClient } from "better-auth/react";

/** Same origin as the app, so no baseURL is needed. */
export const authClient = createAuthClient();

/** The page the browser is on (path + query), so Google sign-in comes back to it. Same-origin by construction. */
export const currentPage = () => window.location.pathname + window.location.search;
