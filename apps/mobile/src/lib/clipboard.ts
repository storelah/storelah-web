// Copy to the clipboard without a new package: React Native core still links its Clipboard module (RCTClipboard in
// React/CoreModules, the Android ClipboardModule), and only the JS wrapper is deprecated (`Clipboard` from
// "react-native" warns that it moved to @react-native-clipboard/clipboard). So it is reached through the public
// TurboModuleRegistry, which neither warns nor needs a dev-client rebuild (docs/architecture/mobile.md "Dependency
// rules"). Swap this one file for expo-clipboard if a later task adds it.
import { TurboModuleRegistry, type TurboModule } from "react-native";

interface ClipboardModule extends TurboModule {
  setString(content: string): void;
}

/** Puts `text` on the clipboard; false when the platform has no clipboard module (nothing was copied). */
export function copyText(text: string): boolean {
  const native = TurboModuleRegistry.get<ClipboardModule>("Clipboard");
  if (!native) return false;
  native.setString(text);
  return true;
}
