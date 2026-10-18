// The user's chats with the builder (web chats/page.tsx), grouped by day in the same rows as Notifications; each reopens on
// Build. Days are labelled against when the list was fetched, never the clock at render time.
import { FlashList } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { StyleSheet, View } from "react-native";

import { timeOfDay } from "@storelah/shared/logs/days";

import { useConversations, type ConversationsPage } from "@/lib/api/queries/conversations";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { DayHeader, LogRow, Tile, dayItems, type DayItem } from "./LogRow";

type Item = DayItem<ConversationsPage["conversations"][number]>;

const getItemType = (item: Item) => item.type;
const keyExtractor = (item: Item) => item.key;

export function ChatsList() {
  const router = useRouter();
  const { data, isPending, isError, refetch, dataUpdatedAt } = useConversations();
  const items = useMemo(
    () => dayItems(data?.conversations ?? [], (c) => c.updatedAt, new Date(dataUpdatedAt)),
    [data, dataUpdatedAt],
  );

  const renderItem = useCallback(
    ({ item }: { item: Item }) => {
      if (item.type === "header") return <DayHeader label={item.label} />;
      const c = item.row;
      return (
        <LogRow
          testID={`chat-${c.id}`}
          lead={<Tile icon="chats" />}
          title={c.title || "Untitled"}
          meta={`Updated ${timeOfDay(c.updatedAt)}`}
          divider={!item.last}
          onPress={() => router.push(LINKS.chat(c.id))}
        />
      );
    },
    [router],
  );

  return (
    <FlashList
      data={items}
      renderItem={renderItem}
      getItemType={getItemType}
      keyExtractor={keyExtractor}
      contentInsetAdjustmentBehavior="automatic"
      ListHeaderComponent={
        isError ? (
          <View style={styles.pad}>
            <Banner
              tone="bad"
              title="Your chats did not load"
              message="Check your connection, then try again."
              action={{ label: "Try Again", onPress: () => void refetch() }}
            />
          </View>
        ) : null
      }
      ListEmptyComponent={
        isPending ? (
          <View testID="chats-loading" style={styles.pad}>
            <Skeleton height={56} />
            <Skeleton height={56} />
          </View>
        ) : data ? (
          <Text tone="ink2" style={styles.pad}>
            Your chats with the builder will be listed here.
          </Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  pad: { padding: SPACE.md, gap: SPACE.md },
});
