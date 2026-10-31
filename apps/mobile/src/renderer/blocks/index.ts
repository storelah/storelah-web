// The generic widget blocks: prop-driven parts the widget kinds compose (renderer/widgets). They hold no template,
// field or currency knowledge; colours and sizes come from ui/tokens.
export { BarChart, barFill, type BarChartProps } from "./BarChart";
export { CategoryBars, type CategoryBar } from "./CategoryBars";
export { ChoiceChips, type ChoiceChip } from "./ChoiceChips";
export { DayDots, type DayDot } from "./DayDots";
export { EMPTY_TEXT, EmptyLine } from "./EmptyLine";
export { badgeTone, EntryRow, type EntryRowProps, type RowSize, type RowTone } from "./EntryRow";
export { Heatmap, heatLayout, type HeatmapFit, type HeatmapProps } from "./Heatmap";
export { LineChart, type LineChartProps } from "./LineChart";
export { ProgressBar, progressRatio } from "./ProgressBar";
export { SectionHeader } from "./SectionHeader";
export { Segmented, type SegmentedOption } from "./Segmented";
export { StatCard, type StatCardProps } from "./StatCard";
export { StatusBadge, StatusNote } from "./StatusBadge";
export { TaskRow, type TaskRowProps } from "./TaskRow";
export { TrendIndicator, trendSpoken } from "./TrendIndicator";
