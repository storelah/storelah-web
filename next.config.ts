import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // @storelah/shared exports TypeScript source.
  transpilePackages: ["@storelah/shared"],
  // The connect pages ask a person to sign in and allow an AI app: never inside another site's frame (clickjacking).
  async headers() {
    const noFrames = [
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Frame-Options", value: "DENY" },
    ];
    return [
      { source: "/connect", headers: noFrames },
      { source: "/connect/:path*", headers: noFrames },
      // The landing's demo phone runs in a sandboxed frame (an opaque origin), so its own fonts are a cross-origin fetch.
      { source: "/landing/fonts/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    ];
  },
  async redirects() {
    return [
      // Template pages lived under the docs before the gallery got its own page.
      { source: "/docs/templates/:slug", destination: "/templates/:slug", permanent: true },
      // Notifications was called Logs. The query (?entry=, ?tab=) is passed on.
      { source: "/logs", destination: "/notifications", permanent: true },
      // Build is gone: a new app starts from a template (docs/architecture/template-foundation.md, "Expenses only").
      // Not permanent, so the path is free again should it come back. The query is passed on, and ignored there.
      { source: "/build", destination: "/templates", permanent: false },
      { source: "/build/:path*", destination: "/templates", permanent: false },
      // Chats went with Build. Saved links land on the apps.
      { source: "/chats", destination: "/apps", permanent: false },
      { source: "/chats/:path*", destination: "/apps", permanent: false },
    ];
  },
};

// withPayload adds what the Payload admin (/admin) needs from the bundler; the app itself is unchanged.
export default withPayload(nextConfig, { devBundleServerPackages: false });
