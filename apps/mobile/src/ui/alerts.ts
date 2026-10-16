// Alerts as promises. HIG: an alert only for irreversible loss (delete an app, a component, an account) or for
// something the person must read before going on.
import { Alert } from "react-native";

/** A two-button Alert as a promise: true when the destructive action is chosen. */
export function confirmDestructive(title: string, message: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: action, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** A one-button informational Alert as a promise: resolves when it is dismissed. */
export function inform(title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: "OK", onPress: () => resolve() }], {
      cancelable: true,
      onDismiss: () => resolve(),
    });
  });
}
