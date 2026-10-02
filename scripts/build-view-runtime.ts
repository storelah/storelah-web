/**
 * Bundles the sandbox runtime for coded views (src/view-runtime/runtime.tsx) into
 * public/view-runtime/runtime.js: React, react-dom, motion/react and @kit in one classic script,
 * loaded by every view frame (src/lib/view-frame.ts). Runs before `next dev` and `next build`;
 * the output is generated, so it is not committed.
 */
import { build } from "esbuild";
import path from "node:path";

// pnpm runs scripts from the package root.
const root = process.cwd();

async function main() {
  const result = await build({
    entryPoints: [path.join(root, "src/view-runtime/runtime.tsx")],
    outfile: path.join(root, "public/view-runtime/runtime.js"),
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2020"],
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    tsconfig: path.join(root, "tsconfig.json"),
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
  });

  const bytes = Object.values(result.metafile.outputs)[0].bytes;
  console.log(`view runtime: public/view-runtime/runtime.js (${(bytes / 1024).toFixed(0)} KB)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
