"use client";

import dynamic from "next/dynamic";
import type { EChartsOption } from "echarts-for-react/lib/types";

/**
 * ECharts, loaded in the browser only (it draws on a canvas and measures its box, so it cannot render on the
 * server; `ssr: false` is only allowed in a client module, hence this file). Options come from ./echarts-base.ts.
 */
export const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });

/** One chart of `height` px, filling its width. Every option change replaces the last one (notMerge). */
export function EChart({ option, height, onEvents }: { option: EChartsOption; height: number; onEvents?: Record<string, (params: unknown) => void> }) {
  return <ReactECharts option={option} style={{ height }} notMerge lazyUpdate onEvents={onEvents} />;
}
