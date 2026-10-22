// A card on Home's sheet drawn as every widget is (StatCard: title, corner status, figure, then the visual), for the
// older component types too (summary_card, burndown, upcoming, goal), so every Home card shares one layout. A card
// whose config asks for a colour fill keeps it: the same StatCard, bare, inside the fill (ColorCard re-declares the
// inks for it).
import { StatCard, type StatCardProps } from "../blocks/StatCard";
import { ColorCard } from "../ColorCard";

export function GlanceCard({ fill, testID, ...card }: StatCardProps & { fill?: string }) {
  if (!fill) return <StatCard {...card} testID={testID} />;
  return (
    <ColorCard fill={fill} testID={testID}>
      <StatCard {...card} bare />
    </ColorCard>
  );
}
