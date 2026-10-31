import { SLOGAN } from "@/lib/site";
import SiteImage from "../opengraph-image";

/** The same share card for X, as opengraph-image.tsx beside it. Next reads these config exports from this file itself. */
export const alt = `storelah. ${SLOGAN}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return SiteImage();
}
