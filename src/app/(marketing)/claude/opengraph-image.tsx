import { SITE_NAME, SLOGAN } from "@/lib/site";
import SiteImage from "../opengraph-image";

/**
 * The site's share card again: this page sets its own openGraph (title, description), which replaces the layout's
 * whole openGraph, file-based image included. Next reads these config exports from this file itself.
 */
export const alt = `${SITE_NAME}. ${SLOGAN}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return SiteImage();
}
