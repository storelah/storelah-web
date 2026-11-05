/**
 * What a template gallery (/templates, the empty Apps page) reads: Storelah's published templates, the same for every
 * reader. Server only (it reads the database).
 */
import { cachedPublished } from "@/lib/templates/cache";
import type { TemplateDetail } from "@/lib/templates/templates";

// The chip values, the gallery order, the chips and what a chip shows (galleryView) are pure and live in the shared
// package; the reads stay here.
export * from "@storelah/shared/templates/gallery";

/**
 * Never fails the page: a gallery that cannot be read is an empty one, and the reason goes to the server log. The
 * list comes from the shared cache (cachedPublished).
 */
export async function readGallery(): Promise<{ published: TemplateDetail[] }> {
  try {
    return { published: await cachedPublished() };
  } catch (e) {
    console.error("Template gallery could not be read:", e);
    return { published: [] };
  }
}
