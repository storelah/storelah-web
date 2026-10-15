import { useRouter } from "expo-router";
import { Linking } from "react-native";

import { API_URL } from "@/lib/api/config";
import { LINKS } from "@/lib/links";
import { ListRow, ListSection } from "@/ui/ListRow";

export const ADMIN_URL = `${API_URL}/admin`;

/**
 * The places that are not in the tab bar: Chats, the template gallery and, for an admin who is not in a read-only
 * session, the admin panel. Admin stays on the web (01-BACKEND-CONTRACT.md), so it opens there; the gallery is native
 * (app/templates/*), since a browser sheet would not carry the app's session and the web would ask to sign in.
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
      <ListRow
        icon="apps"
        title="Templates"
        subtitle="Whole apps to start from"
        onPress={() => router.push(LINKS.templates)}
        testID="settings-templates"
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
