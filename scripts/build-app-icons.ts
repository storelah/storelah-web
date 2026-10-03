/**
 * Writes the app icons (public/app-icons/<key>.webp) from 3dicons (https://3dicons.co, by Vijay Verma, CC0), "Color"
 * style, front ("dynamic") angle. Downloads each render from 3dicons' public file host and shrinks it to a 256 px WebP:
 * crisp at the largest size the app draws an icon (about 120 px on a 2x screen) and a few KB each. One file per key in
 * APP_ICON_KEYS, so the browser loads only the icons on screen. Usage: pnpm app-icons
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { APP_ICON_KEYS, type AppIconKey } from "@/lib/app-icons";

const HOST = "https://pub-821312cfd07a4061bf7b99c1f23ed29b.r2.dev/v1/dynamic/color";
const SIZE = 256;

/** Our icon key -> its 3dicons name. */
const SOURCE: Record<AppIconKey, string> = {
  wallet: "dollar", money: "money", card: "card", piggy_bank: "money-bag", chart: "chart", shopping: "bag", invoice: "file-text",
  dumbbell: "gym", heart: "heart", sleep: "moon", coffee: "takeaway-cup", gift: "gift", calendar: "calender",
  clock: "clock", check: "tick", book: "notebook", note: "pencil", lightbulb: "bulb", laptop: "computer",
  target: "target", star: "star", music: "music", camera: "camera",
  tool: "tool", sun: "sun", fire: "fire", user: "boy",
};

// sharp ships with Next.js (image optimisation); resolved through it rather than added as a dependency.
const req = createRequire(import.meta.url);
type Sharp = (input: Buffer) => {
  resize(w: number, h: number, o: object): ReturnType<Sharp>;
  webp(o: object): ReturnType<Sharp>;
  toBuffer(): Promise<Buffer>;
};
const sharp = req(req.resolve("sharp", { paths: [path.dirname(req.resolve("next/package.json"))] })) as Sharp;

async function main() {
  const out = path.join(process.cwd(), "public/app-icons");
  mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const key of APP_ICON_KEYS) {
    const url = `${HOST}/${SOURCE[key]}-dynamic-color.png`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${key}: ${url} answered ${res.status}`);
    const webp = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 88, alphaQuality: 100 })
      .toBuffer();
    writeFileSync(path.join(out, `${key}.webp`), webp);
    bytes += webp.length;
  }
  writeFileSync(
    path.join(out, "LICENSE.txt"),
    "These icons are from 3dicons (https://3dicons.co) by Vijay Verma, released under CC0 1.0:\nfree for any use, no attribution required.\n",
  );
  console.log(`${APP_ICON_KEYS.length} icons, ${(bytes / 1024).toFixed(0)} KB, in public/app-icons`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
