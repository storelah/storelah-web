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
export const Text = drawing("Text");
export const DashPathEffect = drawing("DashPathEffect");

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
    reset: jest.fn(() => path),
    copy: jest.fn(() => makePath()),
    toSVGString: jest.fn(() => ""),
  };
  return path;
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
    build: jest.fn(() => makePath()),
    detach: jest.fn(() => makePath()),
  };
  return builder;
}

export const Skia = {
  Path: { Make: jest.fn(makePath), MakeFromSVGString: jest.fn(() => makePath()) },
  PathBuilder: { Make: jest.fn(makeBuilder) },
  Color: jest.fn((color: string) => color),
};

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
    Text,
    DashPathEffect,
    Skia.Path.Make,
    Skia.Path.MakeFromSVGString,
    Skia.PathBuilder.Make,
    Skia.Color,
    useFont,
  ].forEach((fn) => fn.mockClear());
}
