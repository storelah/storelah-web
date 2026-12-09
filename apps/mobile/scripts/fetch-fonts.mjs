#!/usr/bin/env node
// Downloads the pinned `geist` npm tarball, checks its integrity and copies the Geist weights the app uses into
// assets/fonts/ (embedded by the expo-font plugin, loaded at runtime by useFonts). Never light or thin weights.
// Usage: node scripts/fetch-fonts.mjs   (from apps/mobile)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "1.7.2";
const TARBALL = `https://registry.npmjs.org/geist/-/geist-${VERSION}.tgz`;
const INTEGRITY = "sha512-Gu5lDFa3pLRyoBlBPf0QIFHVdWAnpco7fS1bJm41jyLPFoguBgiubseUN2oLXMgqZ7uxAxDoXcHMhCY/fOTTgg==";

/** [path inside the tarball, file name in assets/fonts] */
const FILES = [
  ["package/dist/fonts/geist-sans/Geist-Regular.ttf", "Geist-Regular.ttf"],
  ["package/dist/fonts/geist-sans/Geist-Medium.ttf", "Geist-Medium.ttf"],
  ["package/dist/fonts/geist-sans/Geist-SemiBold.ttf", "Geist-SemiBold.ttf"],
  ["package/dist/fonts/geist-sans/Geist-Bold.ttf", "Geist-Bold.ttf"],
  // A note's italic (round 97): its Regular and, in bold, SemiBold faces.
  ["package/dist/fonts/geist-sans/Geist-Italic.ttf", "Geist-Italic.ttf"],
  ["package/dist/fonts/geist-sans/Geist-SemiBoldItalic.ttf", "Geist-SemiBoldItalic.ttf"],
  ["package/dist/fonts/geist-mono/GeistMono-Regular.ttf", "GeistMono-Regular.ttf"],
  ["package/dist/fonts/geist-mono/GeistMono-Medium.ttf", "GeistMono-Medium.ttf"],
  ["package/LICENSE.txt", "OFL.txt"],
];

const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "fonts");

const res = await fetch(TARBALL);
if (!res.ok) throw new Error(`GET ${TARBALL} -> ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const actual = `sha512-${createHash("sha512").update(buf).digest("base64")}`;
if (actual !== INTEGRITY) throw new Error(`geist@${VERSION} integrity mismatch: ${actual}`);

const work = mkdtempSync(join(tmpdir(), "geist-"));
try {
  const tgz = join(work, "geist.tgz");
  writeFileSync(tgz, buf);
  execFileSync("tar", ["-xzf", tgz, "-C", work, ...FILES.map(([from]) => from)]);
  mkdirSync(outDir, { recursive: true });
  for (const [from, to] of FILES) copyFileSync(join(work, from), join(outDir, to));
  console.log(`geist@${VERSION}: copied ${FILES.length} files to ${outDir}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
