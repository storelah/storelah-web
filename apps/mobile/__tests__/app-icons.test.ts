import { APP_ICON_KEYS } from "@storelah/shared/app/app-icons";

import { APP_ICON_SOURCES } from "../assets/app-icons";

// No @types/node in the app: type the two Node helpers the test needs.
declare const __dirname: string;
const { readdirSync } = require("node:fs") as { readdirSync: (dir: string) => string[] };
const { join } = require("node:path") as { join: (...parts: string[]) => string };

const publicDir = join(__dirname, "..", "..", "..", "public", "app-icons");
const assetsDir = join(__dirname, "..", "assets", "app-icons");

describe("app icons", () => {
  it("copies every public/app-icons webp and the licence", () => {
    const copied = new Set(readdirSync(assetsDir));
    const sources = readdirSync(publicDir).filter((f) => f.endsWith(".webp") || f === "LICENSE.txt");
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter((f) => !copied.has(f))).toEqual([]);
  });

  it("has a bundled source for every APP_ICON_KEYS entry", () => {
    for (const key of APP_ICON_KEYS) expect(APP_ICON_SOURCES[key]).toBeDefined();
    expect(Object.keys(APP_ICON_SOURCES).sort()).toEqual([...APP_ICON_KEYS].sort());
  });
});
