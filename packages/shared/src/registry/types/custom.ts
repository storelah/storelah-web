/**
 * custom: a view designed for one app (a "block view"): named queries plus display blocks, stored as data. The spec
 * language, its schema and its checks live in ../custom.ts (the DESIGN-VIEW flow builds on it); this is its module.
 * The app builder never picks it: views are designed one at a time (src/lib/ai/design-view.ts).
 */
import { CustomV1, customFieldKeys, lintCustom } from "../custom";
import { defineComponent } from "../module";

/** Blocks that need room: with any of them, a block view is at least a medium tile. */
const ROOMY_BLOCKS = new Set(["hero", "chart", "bars", "repeat"]);

export const custom = defineComponent({
  type: "custom",
  schema: CustomV1,
  label: "Block view",
  builder: false,
  tile: (cfg) => {
    if (cfg.wide) return { size: "l" };
    const charts = cfg.blocks.some((b) => b.type === "chart");
    const compact = cfg.blocks.length <= 4 && !cfg.blocks.some((b) => ROOMY_BLOCKS.has(b.type));
    return compact ? { size: "s", fit: 240 } : { size: "m", fit: charts ? undefined : 360 };
  },
  lint: (cfg, col) => lintCustom(cfg, col.fields),
  // A designed view reads the field in its queries or blocks: it cannot be patched safely, so it goes.
  fieldKeys: (cfg) => [...customFieldKeys(cfg)],
});
