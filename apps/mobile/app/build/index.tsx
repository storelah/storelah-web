import { useLocalSearchParams } from "expo-router";

import { BuildFlow } from "@/features/build/Conversation";

const param = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/**
 * Build (web /build): pick a template, then make the app as it is or customise it with the builder. `?template=`
 * opens with a pick; `?c=` reopens a conversation (Chats, `storelah://build?c=`).
 */
export default function BuildIndexScreen() {
  const { template, c } = useLocalSearchParams<{ template?: string; c?: string }>();
  return <BuildFlow template={param(template)} conversation={param(c)} />;
}
