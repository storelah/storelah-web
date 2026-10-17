// Alerts as promises. HIG: an alert only for irreversible loss (delete an app, a component, an account) or for
// something the person must read before going on.
import { ActionSheetIOS, Alert, Platform } from "react-native";

import { label } from "./copy";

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

/**
 * A choice between a few actions as a promise: the chosen action's index, or null when the person cancels. iOS shows
 * an action sheet with Cancel at the bottom (HIG "Action sheets"); Android, which has none, shows the same choices in
 * an Alert, its labels in sentence case.
 */
export function chooseAction(title: string, message: string, actions: readonly string[]): Promise<number | null> {
  return new Promise((resolve) => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { title, message, options: [...actions, "Cancel"], cancelButtonIndex: actions.length },
        (index) => resolve(index >= 0 && index < actions.length ? index : null),
      );
      return;
    }
    Alert.alert(
      title,
      message,
      [
        ...actions.map((text, index) => ({ text: label(text), onPress: () => resolve(index) })),
        { text: "Cancel", style: "cancel" as const, onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}
