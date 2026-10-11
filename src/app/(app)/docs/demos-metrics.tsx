/**
 * Docs demos for the number components (summary card, goal, streak, leaderboard), drawn by the real components with
 * sample results shaped like what their loaders return (src/lib/metrics-data.ts). Each export lists one docs entry's
 * examples; page.tsx hands them to a VariantCarousel, which shows one at a time.
 */
import type { Field, FieldOptions } from "@/lib/db/schema";
import { addLocalDays, localToday } from "@/lib/format";
import { GoalComponent } from "@/components/renderer/GoalComponent";
import { LeaderboardComponent } from "@/components/renderer/LeaderboardComponent";
import { StreakComponent } from "@/components/renderer/StreakComponent";
import { SummaryCard } from "@/components/renderer/SummaryCard";
import type { SummaryCardConfig } from "@/lib/registry/components";
import type { GoalConfig, LeaderboardConfig, StreakConfig } from "@/lib/registry/metrics";
import { colored, colorSlide, type PaletteName } from "./palettes";
import { EXPENSES } from "./samples";
import type { DocVariant } from "./VariantCarousel";

/** Sample fields as the loaders hand them to the components. */
function field(key: string, label: string, type: Field["type"], options: FieldOptions = {}): Field {
  return { id: `demo-${key}`, tenantId: "demo", collectionId: "demo", key, label, type, required: false, options, description: "", position: 0 };
}

const amount = EXPENSES.fields.find((f) => f.key === "amount");
const STEPS = field("steps", "Steps", "number");
const KCAL = field("calories", "Calories", "number", { unit: "kcal" });

/** The last 14 days, oldest first, met where `pattern` (newest last) has a 1. */
function strip(today: string, pattern: string) {
  return pattern.split("").map((c, i) => ({ day: addLocalDays(today, i + 1 - pattern.length), met: c === "1" }));
}

export function goalVariants(): DocVariant[] {
  const bar = (look?: PaletteName) => {
    const config: GoalConfig = { collection: "savings", aggregate: "sum", field: "amount", period: "month", target: 1500, style: "bar", label: "Saved" };
    return <GoalComponent title="Monthly savings" {...(look ? colored(config, look) : { config })} value={820} pace={0.35} field={amount} />;
  };
  const ring = (look?: PaletteName) => {
    const config: GoalConfig = { collection: "health", aggregate: "sum", field: "steps", period: "today", target: 10000, style: "ring", label: "Steps" };
    return <GoalComponent title="Steps today" {...(look ? colored(config, look) : { config })} value={6420} field={STEPS} />;
  };
  const gauge = (look?: PaletteName) => {
    const config: GoalConfig = { collection: "meals", aggregate: "sum", field: "calories", period: "week", target: 14000, style: "gauge", direction: "down" };
    return <GoalComponent title="Calories this week" {...(look ? colored(config, look) : { config })} value={7350} pace={0.57} field={KCAL} />;
  };
  return [
    { name: "Bar", node: bar() },
    { name: "Ring", node: ring() },
    { name: "Gauge", node: gauge() },
    { name: colorSlide("Bar", "blue"), node: bar("blue") },
    { name: colorSlide("Ring", "green"), node: ring("green") },
    { name: colorSlide("Gauge", "orange"), node: gauge("orange") },
  ];
}

export function streakVariants(): DocVariant[] {
  const today = localToday();
  const workouts = (look?: PaletteName) => {
    const config: StreakConfig = { collection: "workouts", label: "workouts" };
    return (
      <StreakComponent
        title="Workout streak"
        {...(look ? colored(config, look) : { config })}
        streak={{ current: 6, best: 11, lastDay: today }}
        days={strip(today, "11011100111111")}
        today={today}
      />
    );
  };
  return [
    { name: "Any entry counts", node: workouts() },
    { name: colorSlide("Any entry counts", "orange"), node: workouts("orange") },
    { name: colorSlide("Any entry counts", "purple"), node: workouts("purple") },
  ];
}

export function leaderboardVariants(): DocVariant[] {
  const top = (look?: PaletteName) => {
    const config: LeaderboardConfig = { collection: "expenses", groupBy: "category", aggregate: "sum", field: "amount", period: "month", limit: 5 };
    return (
      <LeaderboardComponent
        title="Top spending"
        {...(look ? colored(config, look) : { config })}
        points={[
          { label: "Bills", value: 1264.4 },
          { label: "Food", value: 908.3 },
          { label: "Transport", value: 412 },
          { label: "Fun", value: 236 },
          { label: "Gifts", value: 98.5 },
        ]}
        field={amount}
      />
    );
  };
  return [
    { name: "Sum, this month", node: top() },
    { name: colorSlide("Sum, this month", "green"), node: top("green") },
    { name: colorSlide("Sum, this month", "red"), node: top("red") },
  ];
}

export function summaryCardVariants(): DocVariant[] {
  const total = (look?: PaletteName) => {
    const config: SummaryCardConfig = { collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" };
    return <SummaryCard title="Spent this month" {...(look ? colored(config, look) : { config })} value={1240} field={amount} />;
  };
  const compare = (look?: PaletteName) => {
    const config: SummaryCardConfig = { collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month", compare: "previous", goodDirection: "down" };
    return <SummaryCard title="Spent this month" {...(look ? colored(config, look) : { config })} value={1240} previous={1410} field={amount} />;
  };
  return [
    { name: "Total", node: total() },
    { name: "Vs last month", node: compare() },
    { name: colorSlide("Total", "green"), node: total("green") },
    { name: colorSlide("Vs last month", "purple"), node: compare("purple") },
  ];
}
