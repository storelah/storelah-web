// The mic (src/features/capture/GlassOrb.tsx, orbLens.ts): the lens is the prototype's filter (`poc.html` `#liquid`), one
// bend per colour in screen mode, made once. The bars are all that moves, so nothing runs while nobody speaks.
import { BlendMode, ColorChannel, Skia } from "@shopify/react-native-skia";
import { render, screen } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import { GlassOrb } from "@/features/capture/GlassOrb";
import { LENS_BOX, LENS_SCALES, lensPaint, resetLensPaint } from "@/features/capture/orbLens";
import { ORB_LENS_MAP } from "@/features/capture/orbLensMap";

const level = { get: () => 0, set: () => {}, value: 0 } as unknown as Reanimated.SharedValue<number>;
const hidden = { includeHiddenElements: true };

beforeEach(() => resetLensPaint());
afterEach(() => jest.restoreAllMocks());

describe("the lens", () => {
  it("bends red, green and blue by the prototype's scales, from its map, across the mic's box", () => {
    lensPaint();
    expect(Skia.Data.fromBase64).toHaveBeenCalledWith(ORB_LENS_MAP);
    const box = { x: 0, y: 0, width: LENS_BOX, height: LENS_BOX };
    expect((Skia.ImageFilter.MakeImage as jest.Mock).mock.calls[0]?.[2]).toEqual(box);

    const bends = (Skia.ImageFilter.MakeDisplacementMap as jest.Mock).mock.calls;
    expect(bends.map((call) => call[2])).toEqual([19, 20, 22]);
    expect(LENS_SCALES).toEqual({ r: 19, g: 20, b: 22 });
    for (const call of bends) {
      expect(call[0]).toBe(ColorChannel.R);
      expect(call[1]).toBe(ColorChannel.G);
      // The source drawing itself is what gets bent.
      expect(call[4]).toBeNull();
    }
  });

  it("keeps each bend to its own colour, and lays them back together in screen mode", () => {
    const paint = lensPaint() as unknown as { setImageFilter: jest.Mock };
    const kept = (Skia.ColorFilter.MakeMatrix as jest.Mock).mock.calls.map(([matrix]) => matrix);
    expect(kept).toEqual([
      [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    ]);
    expect(paint.setImageFilter).toHaveBeenCalledTimes(1);
    const filter = paint.setImageFilter.mock.calls[0]?.[0];
    expect(filter.mode).toBe(BlendMode.Screen);
    expect(filter.background.mode).toBe(BlendMode.Screen);
  });

  it("is made once, however many mics draw", () => {
    expect(lensPaint()).toBe(lensPaint());
    expect(Skia.ImageFilter.MakeDisplacementMap).toHaveBeenCalledTimes(3);
  });

  it("leaves the sphere unbent if the map can't be read", () => {
    (Skia.Image.MakeImageFromEncoded as jest.Mock).mockReturnValueOnce(null);
    expect(lensPaint()).toBeNull();
    render(<GlassOrb size={56} level={level} />);
    expect(screen.getByTestId("glass-orb", hidden)).toBeOnTheScreen();
  });
});

describe("GlassOrb", () => {
  it("runs nothing per frame: only the bars move, on the voice's level", () => {
    const frame = jest.spyOn(Reanimated, "useFrameCallback");
    render(<GlassOrb size={56} level={level} />);
    expect(frame).not.toHaveBeenCalled();
    expect(screen.getByTestId("glass-orb", hidden)).toBeOnTheScreen();
  });
});
