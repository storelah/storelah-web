import { SLOGAN } from "@/lib/site";
import OpenGraphImage from "./opengraph-image";

/** The same share card as opengraph-image.tsx, for X. Next reads these config exports from this file itself. */
export const alt = `storelah. ${SLOGAN}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return OpenGraphImage();
}
