// The dark-mode sweep's worklist and guard (ui/tokens.ts, "v102 port: b4"). A screen drawn in both schemes reads its
// colours through useTheme()/useThemedStyles/useInk(), never a light-only constant. light-reads.baseline.json holds how
// many light-only reads each file still had when dark mode landed: a file may only go down, a file not listed may have
// none, and a file at 0 leaves the list. When the list is empty the sweep is done.
// After converting files, rewrite the list: UPDATE_LIGHT_READS=1 pnpm -F @storelah/mobile exec jest light-reads
import { APP_ROOT, join, read, relative, sources } from "../../test-utils/sources";

import baseline from "./light-reads.baseline.json";

/**
 * The constants that differ by scheme and have a twin in THEME (or in useInk()'s neutrals): the page's neutrals and
 * status colours in COLORS, and the light-only constants beside them in ui/tokens.ts. The template palettes (paper,
 * posters, the brand fill) are the same in both schemes and are not counted.
 */
const LIGHT_ONLY =
  /\bCOLORS\.(?:bg|surface2|surface|lineStrong|line|ink3|ink2|ink|brandTint|new|over|ok|warn|bad)\b|\b(?:SECONDARY_TEXT|PLACEHOLDER|SCRIM|BAR_GLASS|TICK_RING|PREVIEW_FRAME|OK_DOT|PAGE_EDGE|PAGE_DOCK_FADE|TOAST_ACCENT|SKELETON_SHINE)\b/g;

/** Light-only reads in one file's code: imports and comment lines are not reads. */
export function lightReads(text: string): number {
  return text
    .replace(/^(?:import|export)\s[^;]*?\bfrom\s+["'][^"']+["'];?/gm, "")
    .split("\n")
    .filter((line) => !/^\s*(?:\/\/|\*|\/\*)/.test(line))
    .reduce((n, line) => n + (line.match(LIGHT_ONLY)?.length ?? 0), 0);
}

function counts(): Record<string, number> {
  const files = [...sources(join(APP_ROOT, "src")), ...sources(join(APP_ROOT, "app"))]
    .map((path) => relative(APP_ROOT, path))
    .filter((path) => path !== join("src", "ui", "tokens.ts"))
    .sort();
  const out: Record<string, number> = {};
  for (const file of files) {
    const n = lightReads(read(join(APP_ROOT, file)));
    if (n > 0) out[file] = n;
  }
  return out;
}

declare const process: { env: Record<string, string | undefined> };

describe("light-only colour reads", () => {
  const now = counts();
  const was = baseline as Record<string, number>;

  if (process.env.UPDATE_LIGHT_READS) {
    it("rewrites the baseline", () => {
      const { writeFileSync } = require("node:fs") as { writeFileSync: (p: string, s: string) => void };
      writeFileSync(join(APP_ROOT, "__tests__/ui/light-reads.baseline.json"), `${JSON.stringify(now, null, 2)}\n`);
    });
    return;
  }

  it("never grows in a file, and a file with none stays at none", () => {
    const grew = Object.entries(now)
      .filter(([file, n]) => n > (was[file] ?? 0))
      .map(([file, n]) => `${file}: ${was[file] ?? 0} → ${n}`);
    expect(grew).toEqual([]);
  });

  it("counts reads, not imports or comments", () => {
    const code = [
      'import {\n  COLORS,\n  SECONDARY_TEXT,\n} from "@/ui/tokens";',
      "// COLORS.bg in a comment",
      "const s = StyleSheet.create({ a: { color: COLORS.ink, backgroundColor: COLORS.surface2 } });",
      "const b = { color: SECONDARY_TEXT, fill: COLORS.paper, brand: COLORS.brand };",
    ].join("\n");
    expect(lightReads(code)).toBe(3);
  });
});
