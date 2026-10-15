import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // @storelah/shared exports TypeScript source.
  transpilePackages: ["@storelah/shared"],
  async redirects() {
    // Template pages lived under the docs before the gallery got its own page.
    return [{ source: "/docs/templates/:slug", destination: "/templates/:slug", permanent: true }];
  },
};

// withPayload adds what the Payload admin (/admin) needs from the bundler; the app itself is unchanged.
export default withPayload(nextConfig, { devBundleServerPackages: false });
