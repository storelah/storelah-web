import * as Haptics from "expo-haptics";

import { haptic, setHapticsMuted } from "../../src/ui/haptics";

const count = (Haptics as unknown as { __count: (kind: string) => number }).__count;

afterEach(() => setHapticsMuted(false));

describe("haptic", () => {
  it("maps each kind to one expo-haptics call", () => {
    haptic.selection();
    haptic.light();
    haptic.medium();
    haptic.success();
    haptic.error();
    expect(count("selection")).toBe(1);
    expect(count("impact:light")).toBe(1);
    expect(count("impact:medium")).toBe(1);
    expect(count("notification:success")).toBe(1);
    expect(count("notification:error")).toBe(1);
  });

  it("is a no-op while muted", () => {
    setHapticsMuted(true);
    haptic.selection();
    haptic.light();
    haptic.medium();
    haptic.success();
    haptic.error();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });
});
