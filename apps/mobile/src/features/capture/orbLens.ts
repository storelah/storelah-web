// The mic's lens (poc.html `#liquid`): it bends only its own sphere, at the rim, a little further for blue than for red
// so the bend fringes. One displacement per colour from the prototype's map, each kept to its own channel, then laid
// back together in screen mode. The filter never changes, only the bars under it do (design risk "The mic").
import { BlendMode, ColorChannel, FilterMode, MipmapMode, Skia, type SkPaint } from "@shopify/react-native-skia";

import { ORB_LENS_MAP } from "./orbLensMap";

/** The box the prototype draws the mic in. The lens's numbers are in it. */
export const LENS_BOX = 56;
/** How far each colour is bent (`#liquid`'s `scale`s). */
export const LENS_SCALES = { r: 19, g: 20, b: 22 } as const;

const keepOnly = (channel: 0 | 1 | 2): number[] => {
  const matrix = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
  matrix[channel * 6] = 1;
  return matrix;
};

function makeLensPaint(): SkPaint | null {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(ORB_LENS_MAP));
  if (!image) return null;
  const box = Skia.XYWHRect(0, 0, LENS_BOX, LENS_BOX);
  const map = Skia.ImageFilter.MakeImage(
    image,
    Skia.XYWHRect(0, 0, image.width(), image.height()),
    box,
    FilterMode.Linear,
    MipmapMode.None,
  );
  const bent = (scale: number, channel: 0 | 1 | 2) =>
    Skia.ImageFilter.MakeColorFilter(
      Skia.ColorFilter.MakeMatrix(keepOnly(channel)),
      Skia.ImageFilter.MakeDisplacementMap(ColorChannel.R, ColorChannel.G, scale, map, null, box),
    );
  const paint = Skia.Paint();
  paint.setImageFilter(
    Skia.ImageFilter.MakeBlend(
      BlendMode.Screen,
      Skia.ImageFilter.MakeBlend(BlendMode.Screen, bent(LENS_SCALES.r, 0), bent(LENS_SCALES.g, 1)),
      bent(LENS_SCALES.b, 2),
    ),
  );
  return paint;
}

let lens: SkPaint | null | undefined;

/** The lens as a layer's paint, made once and shared. Null if the map can't be read: the sphere is then drawn unbent. */
export function lensPaint(): SkPaint | null {
  if (lens === undefined) lens = makeLensPaint();
  return lens;
}

/** Forgets the paint, so a test can make it again. */
export function resetLensPaint(): void {
  lens = undefined;
}
