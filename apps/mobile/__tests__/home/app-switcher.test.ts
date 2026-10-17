// Home's switcher (features/home/AppSwitcher.tsx): the selected app's name is the band's plain white and the others a
// muted white, so brightness alone marks the selection, with no blue.
import { switcherInks } from "@/features/home/AppSwitcher";
import { DARK_INK, HOME } from "@/ui/tokens";

describe("switcherInks", () => {
  it("lights the selected name white and mutes the others to white at 35 %", () => {
    expect(switcherInks(false)).toEqual({ selected: "#ffffff", rest: "rgba(255, 255, 255, 0.35)" });
    expect(switcherInks(false).selected).toBe(DARK_INK.ink);
    expect(Object.values(switcherInks(false))).not.toContain(HOME.active);
  });

  it("steps the other names up under Increase Contrast, still white", () => {
    expect(switcherInks(true)).toEqual({ selected: "#ffffff", rest: "rgba(255, 255, 255, 0.55)" });
  });
});
