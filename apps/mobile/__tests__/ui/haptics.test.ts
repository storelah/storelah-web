import { renderHook } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";

import { haptic, setHapticsMuted, useOutcomeHaptic } from "../../src/ui/haptics";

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

describe("useOutcomeHaptic", () => {
  const outcome = (initial: "success" | "error" | null) =>
    renderHook(({ o }: { o: "success" | "error" | null }) => useOutcomeHaptic(o), { initialProps: { o: initial } });

  it("fires once as a result lands, not again on later renders", () => {
    const { rerender } = outcome(null);
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    rerender({ o: "success" });
    rerender({ o: "success" });
    expect(count("notification:success")).toBe(1);
  });

  it("fires the error for a failed one", () => {
    const { rerender } = outcome(null);
    rerender({ o: "error" });
    expect(count("notification:error")).toBe(1);
    expect(count("notification:success")).toBe(0);
  });

  it("stays silent for a result already there on mount", () => {
    const { rerender } = outcome("success");
    rerender({ o: "success" });
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
  });

  it("fires for a result that mounts as it arrives", () => {
    const { rerender } = renderHook(() => useOutcomeHaptic("success", true));
    rerender({});
    expect(count("notification:success")).toBe(1);
  });
});
