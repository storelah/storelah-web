import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SITE_NAME, SLOGAN } from "@/lib/site";

/**
 * The share card for every marketing page (the landing's look): white, the wordmark, the slogan in Manrope bold set
 * tight in ink. Generated at build time; twitter-image.tsx serves the same picture.
 */
export const alt = `${SITE_NAME}. ${SLOGAN}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const manropeBold = await readFile(join(process.cwd(), "assets/fonts/Manrope-Bold.ttf"));
const wordmark = await readFile(join(process.cwd(), "public/brand/storelah-wordmark.svg"));
const wordmarkSrc = `data:image/svg+xml;base64,${wordmark.toString("base64")}`;
/** The wordmark's viewBox is 7908 × 1561. */
const WORDMARK_W = 360;
const WORDMARK_H = Math.round((WORDMARK_W * 1561) / 7908);

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#ffffff",
          fontFamily: "Manrope",
        }}
      >
        <img src={wordmarkSrc} width={WORDMARK_W} height={WORDMARK_H} alt="" />
        <div style={{ marginTop: 56, fontSize: 84, fontWeight: 700, lineHeight: 1.02, letterSpacing: "-0.045em", color: "#0a0a0a", textAlign: "center", maxWidth: 900 }}>
          {SLOGAN}
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Manrope", data: manropeBold, style: "normal", weight: 700 }] },
  );
}
