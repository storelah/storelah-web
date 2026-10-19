// The template gallery (web src/app/(app)/templates/(gallery)/page.tsx): ready-made apps to start from, each drawn as a
// TemplateCard: Storelah's six featured templates (FEATURED_TEMPLATE_SLUGS), under a line that says what a template is.
// When the reader has templates of their own, "All" and "Yours" chips switch between the six and theirs (drafts included).
// The list comes with each template's spec (`?detail=1`) so the thumbs are drawn on the phone from sample entries.
// One column on a phone, two from a wide screen.
import { FlashList } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { RefreshControl, StyleSheet, useWindowDimensions, View } from "react-native";

import { ALL, galleryView, TEMPLATES_INTRO } from "@storelah/shared/templates/gallery";

import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { useTemplates } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { CategoryChips } from "./CategoryChips";
import { previewToday, type Template } from "./preview";
import { TemplateCard, TemplateCardSkeleton } from "./TemplateCard";

/** From this width the gallery has two columns. */
const TWO_UP = 700;
const SKELETONS = [0, 1, 2];

const keyOf = (t: Template) => t.slug;

export function Gallery({ initialCategory }: { initialCategory?: string }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const columns = width >= TWO_UP ? 2 : 1;
  const query = useTemplates({ detail: true });
  const [asked, setAsked] = useState(initialCategory ?? ALL);
  const [pulling, setPulling] = useState(false);
  // A chip that went away (the last of "Yours" deleted) falls back to "All".
  const { chips, active, shown } = useMemo(
    () => galleryView(query.data?.templates ?? [], query.data?.mine ?? [], asked),
    [query.data, asked],
  );
  // One day for every thumb on screen.
  const today = useMemo(() => previewToday(), []);

  const onOpen = useCallback((slug: string) => router.push(LINKS.template(slug)), [router]);
  const renderItem = useCallback(
    ({ item }: { item: Template }) => (
      <View style={styles.cell}>
        <TemplateCard template={item} today={today} onOpen={onOpen} />
      </View>
    ),
    [today, onOpen],
  );

  async function onRefresh() {
    setPulling(true);
    try {
      await query.refetch();
    } finally {
      setPulling(false);
    }
  }

  const header = (
    <View style={styles.header}>
      <ReadOnlyNotice />
      <Text tone="ink2">{TEMPLATES_INTRO}</Text>
      {chips.length > 1 ? <CategoryChips items={chips} active={active} onSelect={setAsked} /> : null}
      {query.isError && !query.data ? (
        <Banner
          tone="bad"
          title="Templates did not load"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: () => void query.refetch() }}
        />
      ) : null}
    </View>
  );

  const empty = query.isPending ? (
    <View testID="templates-loading" style={styles.loading}>
      {SKELETONS.map((i) => (
        <TemplateCardSkeleton key={i} />
      ))}
    </View>
  ) : query.data ? (
    <Text tone="ink3" style={styles.empty}>
      Templates people publish from their apps will be listed here.
    </Text>
  ) : null;

  return (
    <FlashList
      key={columns}
      testID="templates-gallery"
      data={shown}
      numColumns={columns}
      renderItem={renderItem}
      keyExtractor={keyOf}
      extraData={today}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} />}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE.md - SPACE.sm, paddingBottom: SPACE.xl },
  header: { gap: SPACE.md, paddingHorizontal: SPACE.sm, paddingTop: SPACE.sm, paddingBottom: SPACE.lg },
  cell: { flex: 1, paddingHorizontal: SPACE.sm, paddingBottom: SPACE.xl },
  loading: { gap: SPACE.xl, paddingHorizontal: SPACE.sm },
  empty: { textAlign: "center", paddingVertical: SPACE.xl, paddingHorizontal: SPACE.md },
});
