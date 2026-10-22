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
    ];
  },
  async redirects() {
    return [
      // Template pages lived under the docs before the gallery got its own page.
      { source: "/docs/templates/:slug", destination: "/templates/:slug", permanent: true },
      // Notifications was called Logs. The query (?entry=, ?tab=) is passed on.
      { source: "/logs", destination: "/notifications", permanent: true },
    ];
  },
};

// withPayload adds what the Payload admin (/admin) needs from the bundler; the app itself is unchanged.
export default withPayload(nextConfig, { devBundleServerPackages: false });
