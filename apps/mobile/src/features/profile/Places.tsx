import { useRouter } from "expo-router";
import { Linking } from "react-native";

import { API_URL } from "@/lib/api/config";
import { LINKS } from "@/lib/links";
import { ListRow, ListSection } from "@/ui/ListRow";

export const ADMIN_URL = `${API_URL}/admin`;

/**
 * The places that are not in the tab bar: Chats and, for an admin who is not in a read-only session, the admin panel.
 * Admin stays on the web (01-BACKEND-CONTRACT.md), so it opens there. There is no Templates row until T43 builds
 * app/templates/*: the web gallery cannot stand in, because a browser sheet does not carry the app's session (it lives
 * in SecureStore), so the web sends it to the sign-in wall.
 */
export function Places({ admin }: { admin: boolean }) {
  const router = useRouter();
  return (
    <ListSection>
      <ListRow
        icon="chats"
        title="Chats"
        subtitle="Your conversations with the builder"
        onPress={() => router.push(LINKS.chats)}
      />
      {admin ? (
        <ListRow
          icon="settings"
          title="Admin"
          subtitle="The admin panel, on the web"
          accessibilityRole="link"
          onPress={() => void Linking.openURL(ADMIN_URL).catch(() => {})}
          testID="settings-admin"
        />
      ) : null}
    </ListSection>
  );
}
