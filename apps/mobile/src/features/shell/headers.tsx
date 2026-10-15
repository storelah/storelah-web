// Header buttons for the tab stacks: Build is the "+" on Apps, Settings the gear on Logs (03-ARCHITECTURE.md).
import { useRouter } from "expo-router";
import { StyleSheet } from "react-native";

import { LINKS } from "@/lib/links";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.button}>
      <Icon name={icon} size={24} />
    </PressableScale>
  );
}

export function SettingsButton() {
  const router = useRouter();
  return <HeaderButton icon="settings" label="Settings" onPress={() => router.push(LINKS.settings)} />;
}

export function AddButton() {
  const router = useRouter();
  return <HeaderButton icon="add" label="Build an App" onPress={() => router.push(LINKS.build)} />;
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
