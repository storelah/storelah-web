import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { giveConsent } from "@/lib/consent";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { signOutAndReset, useSession } from "@/lib/auth/session";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { label } from "@/ui/copy";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

// Who processes what, by kind and job, with no vendor named (02-FEATURE-PARITY.md "AI consent"). Keep in step with the
// privacy policy (src/app/(marketing)/privacy/page.tsx); which company does each job is in docs/agents/working-notes.md.
const PROCESSORS = [
  { name: "An AI speech-to-text service", does: "turns your voice recordings into text." },
  { name: "An AI language service", does: "reads what you said to fill in entries." },
  { name: "An AI routing service", does: "decides which app and table an entry belongs in." },
] as const;

export default function Consent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = useSession().me?.user.id;

  function agree() {
    if (!userId) return;
    giveConsent(userId);
    router.replace("/");
  }

  // Not agreeing, or signed in with the wrong account: leave without consenting.
  async function switchAccount() {
    await signOutAndReset(queryClient);
    router.replace("/sign-in");
  }

  return (
    <Screen contentContainerStyle={styles.content}>
      <Text variant="title">{label("Before You Start")}</Text>
      <Text tone="ink2">
        Storelah sends what you record and type to these outside AI services to do its work, only once you agree. They
        process it for Storelah only.
      </Text>
      <Card>
        <View style={styles.list}>
          {PROCESSORS.map((p) => (
            <Text key={p.name}>
              <Text variant="label">{p.name}</Text> {p.does}
            </Text>
          ))}
        </View>
      </Card>
      <Button label="Agree and Continue" onPress={agree} disabled={!userId} testID="consent-agree" />
      <Button label="Privacy Policy" variant="ghost" onPress={openPrivacyPolicy} />
      <Button label="Use Another Account" variant="ghost" onPress={switchAccount} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.lg, gap: SPACE.md },
  list: { gap: SPACE.md },
});
