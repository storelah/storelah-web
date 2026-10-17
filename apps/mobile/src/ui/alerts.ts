// Alerts as promises. HIG: an alert only for irreversible loss (delete an app, a component, an account) or for
// something the person must read before going on. Like the other primitives, the title and the buttons are control copy
// in title case, shown in sentence case on Android (ui/copy.ts); the message is a sentence already and is left as given.
import { Alert } from "react-native";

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
