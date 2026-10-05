import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
};

// withPayload adds what the Payload admin (/admin) needs from the bundler; the app itself is unchanged.
export default withPayload(nextConfig, { devBundleServerPackages: false });
