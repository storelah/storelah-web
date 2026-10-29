// Alerts as promises. HIG: an alert only for irreversible loss (delete an app, a component, an account) or for
// something the person must read before going on. Like the other primitives, the title and the buttons are control copy
// in title case, shown in sentence case on Android (ui/copy.ts); the message is a sentence already and is left as given.
import { ActionSheetIOS, Alert, Platform } from "react-native";

import { label } from "./copy";

export type AlertOptions = {
  /** Show the title exactly as given: one naming user content, cased with label`Delete “${name}”?`. */
  verbatim?: boolean;
};

const titleOf = (title: string, { verbatim = false }: AlertOptions) => (verbatim ? title : label(title));

/** A two-button Alert as a promise: true when the destructive action is chosen. */
export function confirmDestructive(
  title: string,
  message: string,
  action: string,
  options: AlertOptions = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      titleOf(title, options),
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: label(action), style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** A one-button informational Alert as a promise: resolves when it is dismissed. */
export function inform(title: string, message: string, options: AlertOptions = {}): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(titleOf(title, options), message, [{ text: "OK", onPress: () => resolve() }], {
      cancelable: true,
      onDismiss: () => resolve(),
    });
  });
}

/**
 * A choice between a few actions as a promise: the chosen action's index, or null when the person cancels. iOS shows
 * an action sheet with Cancel at the bottom (HIG "Action sheets"); Android, which has none, shows the same choices in
 * an Alert, its title and labels in sentence case.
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
      label(title),
      message,
      [
        ...actions.map((text, index) => ({ text: label(text), onPress: () => resolve(index) })),
        { text: "Cancel", style: "cancel" as const, onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/**
 * A destructive action confirmed in an action sheet (HIG "Action sheets": its red action over Cancel), as a promise:
 * true when it is chosen. Android, which has none, asks in an Alert.
 */
export function confirmInSheet(action: string, message?: string): Promise<boolean> {
  if (Platform.OS !== "ios") return confirmDestructive(`${action}?`, message ?? "", action);
  return new Promise((resolve) => {
    ActionSheetIOS.showActionSheetWithOptions(
      { message, options: [action, "Cancel"], destructiveButtonIndex: 0, cancelButtonIndex: 1 },
      (index) => resolve(index === 0),
    );
  });
}
