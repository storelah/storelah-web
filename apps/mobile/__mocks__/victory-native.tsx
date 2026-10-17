// Jest mock for victory-native, written by hand: the real charts need a Skia canvas and a measured layout. Charts
// render a View and call their render function with points laid out on a 300 × 200 plot, so the series a view draws
// (and the props it gives them) can be checked. Drawing components render a View carrying their props.
import type { ReactNode } from "react";
import { View } from "react-native";

type Row = Record<string, unknown>;
type DrawProps = { children?: ReactNode; testID?: string } & Record<string, unknown>;

const BOUNDS = { left: 0, right: 300, top: 0, bottom: 200 };

function drawing(name: string) {
  return jest.fn(({ children, testID }: DrawProps) => <View testID={testID ?? `victory-${name}`}>{children}</View>);
}

export const Bar = drawing("Bar");
export const Line = drawing("Line");
export const Area = drawing("Area");
export const StackedBar = drawing("StackedBar");
const BarGroupRoot = drawing("BarGroup");
export const BarGroup = Object.assign(BarGroupRoot, { Bar: drawing("BarGroupBar") });

export const CartesianChart = jest.fn(
  ({
    data,
    xKey,
    yKeys,
    children,
  }: {
    data: Row[];
    xKey: string;
    yKeys: string[];
    children: (args: unknown) => ReactNode;
  }) => {
    const step = data.length > 1 ? (BOUNDS.right - BOUNDS.left) / (data.length - 1) : 0;
    const points = Object.fromEntries(
      yKeys.map((k) => [
        k,
        data.map((d, i) => {
          const y = d[k] as number | null | undefined;
          return { x: BOUNDS.left + i * step, xValue: d[xKey], y: y == null ? y : BOUNDS.bottom - y, yValue: y };
        }),
      ]),
    );
    return (
      <View testID="victory-cartesian">
        {children({
          points,
          chartBounds: BOUNDS,
          yScale: (v: number) => BOUNDS.bottom - v,
          xTicks: [],
          yTicks: [],
          canvasSize: { width: 300, height: 200 },
        })}
      </View>
    );
  },
);

export const PolarChart = jest.fn(({ children }: DrawProps) => <View testID="victory-polar">{children}</View>);

export const Pie = {
  Chart: jest.fn(({ children }: { children?: (args: unknown) => ReactNode }) => (
    <View testID="victory-pie">{children ? children({ slice: {} }) : null}</View>
  )),
  Slice: drawing("PieSlice"),
  SliceAngularInset: drawing("PieSliceAngularInset"),
  Label: drawing("PieLabel"),
};

const sv = <T,>(value: T) => {
  let current = value;
  return {
    value: current,
    get: () => current,
    set: (v: T) => {
      current = v;
    },
  };
};

export const useChartPressState = jest.fn((init: { x: unknown; y: Record<string, number> }) => ({
  state: {
    isActive: sv(false),
    matchedIndex: sv(-1),
    yIndex: sv(-1),
    x: { value: sv(init.x), position: sv(0) },
    y: Object.fromEntries(Object.entries(init.y).map(([k, v]) => [k, { value: sv(v), position: sv(0) }])),
  },
  isActive: false,
}));
