// The blocks take every colour from ui/tokens: no hex or rgb() literal may sit in their source. (Node's fs, typed
// here by hand: the app's tsconfig carries no Node types.)
type Fs = { readdirSync(dir: string): string[]; readFileSync(file: string, encoding: "utf8"): string };
declare const require: (id: string) => unknown;
declare const __dirname: string;
const { readdirSync, readFileSync } = require("fs") as Fs;

const DIR = `${__dirname}/../../../src/renderer/blocks`;
const files: string[] = readdirSync(DIR).filter((f) => /\.tsx?$/.test(f));
const source = (file: string) => readFileSync(`${DIR}/${file}`, "utf8");

describe("widget blocks hold no colour literals", () => {
  it("finds the blocks", () => {
    expect(files.length).toBeGreaterThanOrEqual(13);
  });

  it.each(files)("%s has no hex colour", (file: string) => {
    expect(source(file).match(/#[0-9a-fA-F]{3,8}\b/g)).toBeNull();
  });

  it.each(files)("%s has no rgb() colour", (file: string) => {
    expect(source(file)).not.toMatch(/rgba?\(/);
  });
});
