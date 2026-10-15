// A card that cannot be drawn: the server's Problem text (invalid config, no renderer, unknown collection, a failed
// query), or a view that threw while drawing (CardBoundary). One card only: the rest of the overview still draws.
import { Component, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { ColorCard } from "./ColorCard";

export function Problem({ message, testID }: { message: string; testID?: string }) {
  return (
    <ColorCard testID={testID} accessible accessibilityRole="alert" accessibilityLabel={message}>
      <View style={styles.row}>
        <Icon name="alert" size={18} tone="bad" />
        <Text variant="label" tone="bad" style={styles.text}>
          {message}
        </Text>
      </View>
    </ColorCard>
  );
}

/** Turns a view that throws while drawing into its Problem card instead of taking the whole page down. */
export class CardBoundary extends Component<{ title: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (this.state.failed) return <Problem message={`${this.props.title} could not be drawn.`} />;
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm },
  text: { flex: 1 },
});
