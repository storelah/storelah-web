// Jest mock for @shopify/react-native-skia, written by hand: the shipped jestSetup.js needs global.CanvasKit from its
// node jestEnv, which conflicts with jest-expo. Drawing components render a View with their props.
import type { ReactNode } from "react";
import { View } from "react-native";

type DrawProps = { children?: ReactNode; testID?: string } & Record<string, unknown>;

const created = new Map<string, number>();

function drawing(name: string) {
  const Component = jest.fn(({ children, testID }: DrawProps) => (
    <View testID={testID ?? `skia-${name}`}>{children}</View>
  ));
  return Component;
}

export const Canvas = drawing("Canvas");
export const Group = drawing("Group");
export const Path = drawing("Path");
export const Circle = drawing("Circle");
export const Rect = drawing("Rect");
export const RoundedRect = drawing("RoundedRect");
export const Line = drawing("Line");
export const LinearGradient = drawing("LinearGradient");
export const RadialGradient = drawing("RadialGradient");
export const SweepGradient = drawing("SweepGradient");
export const Text = drawing("Text");
export const DashPathEffect = drawing("DashPathEffect");
export const BlurMask = drawing("BlurMask");
export const Oval = drawing("Oval");
export const Picture = drawing("Picture");

type MockPath = Record<string, jest.Mock>;

function makePath(): MockPath {
  created.set("path", (created.get("path") ?? 0) + 1);
  const path: MockPath = {
    moveTo: jest.fn(() => path),
    lineTo: jest.fn(() => path),
    cubicTo: jest.fn(() => path),
    quadTo: jest.fn(() => path),
    close: jest.fn(() => path),
    addCircle: jest.fn(() => path),
    addRect: jest.fn(() => path),
    addRRect: jest.fn(() => path),
    reset: jest.fn(() => path),
    copy: jest.fn(() => makePath()),
    toSVGString: jest.fn(() => ""),
  };
  return path;
}

type MockRect = { x: number; y: number; width: number; height: number };

/** What a picture's canvas was asked to draw: each rounded rect with the paint's alpha at the time. */
export type DrawnRRect = { rect: MockRect; rx: number; alpha: number };

function makePaint() {
  const paint = {
    alpha: 1,
    color: null as unknown,
    setAntiAlias: jest.fn(),
    setColor: jest.fn((c: unknown) => void (paint.color = c)),
    setAlphaf: jest.fn((a: number) => void (paint.alpha = a)),
    setImageFilter: jest.fn(),
  };
  return paint;
}

function makeBuilder(): MockPath {
  const builder: MockPath = {
    moveTo: jest.fn(() => builder),
    lineTo: jest.fn(() => builder),
    cubicTo: jest.fn(() => builder),
    quadTo: jest.fn(() => builder),
    close: jest.fn(() => builder),
    addCircle: jest.fn(() => builder),
    addRect: jest.fn(() => builder),
    addRRect: jest.fn(() => builder),
    build: jest.fn(() => makePath()),
    detach: jest.fn(() => makePath()),
  };
  return builder;
}

export const Skia = {
  Path: { Make: jest.fn(makePath), MakeFromSVGString: jest.fn(() => makePath()) },
  PathBuilder: { Make: jest.fn(makeBuilder) },
  Color: jest.fn((color: string) => color),
  Paint: jest.fn(makePaint),
  XYWHRect: jest.fn((x: number, y: number, width: number, height: number) => ({ x, y, width, height })),
  RRectXY: jest.fn((rect: MockRect, rx: number, ry: number) => ({ rect, rx, ry })),
  Data: { fromBase64: jest.fn((base64: string) => ({ base64 })) },
  Image: { MakeImageFromEncoded: jest.fn((): unknown => ({ width: () => 128, height: () => 128 })) },
  ColorFilter: { MakeMatrix: jest.fn((matrix: number[]) => ({ matrix })) },
  ImageFilter: {
    MakeImage: jest.fn((...args: unknown[]) => ({ image: args })),
    MakeColorFilter: jest.fn((filter: unknown, input: unknown) => ({ filter, input })),
    MakeBlend: jest.fn((mode: unknown, background: unknown, foreground: unknown) => ({ mode, background, foreground })),
    MakeDisplacementMap: jest.fn((x: unknown, y: unknown, scale: number, map: unknown, input: unknown) => ({
      x,
      y,
      scale,
      map,
      input,
    })),
  },
};

export const BlendMode = { Screen: "screen" };
export const ColorChannel = { R: "r", G: "g", B: "b", A: "a" };
export const FilterMode = { Nearest: 0, Linear: 1 };
export const MipmapMode = { None: 0 };

/** Runs the drawing callback against a recording canvas; the "picture" is the list of what was drawn. */
export const createPicture = jest.fn((draw: (canvas: unknown) => void) => {
  const drawn: DrawnRRect[] = [];
  draw({
    drawRRect: (rr: { rect: MockRect; rx: number }, paint: { alpha: number }) =>
      drawn.push({ rect: rr.rect, rx: rr.rx, alpha: paint.alpha }),
  });
  return { drawn };
});

export const vec = (x = 0, y = 0) => ({ x, y });
export const useFont = jest.fn(() => null);

/** Test helper: how many Skia paths were made. */
export const __pathCount = () => created.get("path") ?? 0;

export function __reset() {
  created.clear();
  [
    Canvas,
    Group,
    Path,
    Circle,
    Rect,
    RoundedRect,
    Line,
    LinearGradient,
    RadialGradient,
    SweepGradient,
    Text,
    DashPathEffect,
    BlurMask,
    Oval,
    Picture,
    createPicture,
    Skia.Paint,
    Skia.XYWHRect,
    Skia.RRectXY,
    Skia.Path.Make,
    Skia.Path.MakeFromSVGString,
    Skia.PathBuilder.Make,
    Skia.Color,
    Skia.Data.fromBase64,
    Skia.Image.MakeImageFromEncoded,
    Skia.ColorFilter.MakeMatrix,
    Skia.ImageFilter.MakeImage,
    Skia.ImageFilter.MakeColorFilter,
    Skia.ImageFilter.MakeBlend,
    Skia.ImageFilter.MakeDisplacementMap,
    useFont,
  ].forEach((fn) => fn.mockClear());
}
