// The app's own source files, for tests that check a rule over the code itself (MOTION.md names every animation,
// copy outside a primitive goes through ui/copy.ts). There is no @types/node in the app, so the Node helpers these
// tests need are typed here.
declare const __dirname: string;
type Entry = { name: string; isDirectory: () => boolean };
const { readdirSync, readFileSync } = require("node:fs") as {
  readdirSync: (dir: string, options: { withFileTypes: true }) => Entry[];
  readFileSync: (path: string, encoding: "utf8") => string;
};
const { basename, join, relative } = require("node:path") as {
  basename: (path: string) => string;
  join: (...parts: string[]) => string;
  relative: (from: string, to: string) => string;
};

export { basename, join, relative };

/** apps/mobile. */
export const APP_ROOT = join(__dirname, "..");

/** A file's text. */
export const read = (path: string): string => readFileSync(path, "utf8");

/** Every .ts and .tsx file under `dir`, at any depth. */
export function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}
