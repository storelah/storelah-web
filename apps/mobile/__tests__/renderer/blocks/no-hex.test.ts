// The widget blocks, the widget kinds, Home, the app page and the dock take every colour from ui/tokens: no hex or
// rgb() literal may sit in their code. Comments may name a colour; they are left out of the check. (Node's fs, typed
// here by hand: the app's tsconfig carries no Node types.)
type Fs = {
  readdirSync(dir: string): string[];
  readFileSync(file: string, encoding: "utf8"): string;
  statSync(path: string): { isDirectory(): boolean };
};
declare const require: (id: string) => unknown;
declare const __dirname: string;
const { readdirSync, readFileSync, statSync } = require("fs") as Fs;

const SRC = `${__dirname}/../../../src`;
const DIRS = [
  "renderer/blocks",
  "renderer/widgets",
  "renderer/tree",
  "features/home",
  "features/app",
  "features/setup",
  "features/numbers",
  "features/record",
];
const FILES = [
  "features/shell/FloatingTabBar.tsx",
  "features/templates/TemplateDetail.tsx",
  "features/templates/HomePreview.tsx",
  "features/structure/TemplateSettings.tsx",
];

/** Every .ts/.tsx file under `dir` (relative to src), recursively. */
function walk(dir: string): string[] {
  return readdirSync(`${SRC}/${dir}`).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(`${SRC}/${rel}`).isDirectory()) return walk(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}

const files: string[] = [...DIRS.flatMap(walk), ...FILES];

/** The file's code without its comments (a "//" after ":" is a URL, not a comment). */
const code = (file: string) =>
  readFileSync(`${SRC}/${file}`, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("widgets, Home, the app page and the dock hold no colour literals", () => {
  it("finds the files", () => {
    expect(files.filter((f) => f.startsWith("renderer/blocks/")).length).toBeGreaterThanOrEqual(13);
    expect(files).toEqual(
      expect.arrayContaining([
        "renderer/widgets/kinds/heatmap.tsx",
        "features/home/TodayCard.tsx",
        "features/app/AppPage.tsx",
      ]),
    );
  });

  it.each(files)("%s has no hex colour", (file: string) => {
    expect(code(file).match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
  });

  it.each(files)("%s has no rgb() colour", (file: string) => {
    expect(code(file)).not.toMatch(/rgba?\(/);
  });
});
