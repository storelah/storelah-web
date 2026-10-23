import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

/**
 * Better Auth. The MCP layer's guards on its OAuth endpoints (per-IP limits on registration and client discovery, the
 * stale-refresh refusal) are a Better Auth plugin (src/lib/mcp/auth-plugin.ts), so they read what the endpoints read.
 */
export const { GET, POST } = toNextJsHandler(auth);
