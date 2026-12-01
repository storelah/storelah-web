import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

import { sheet, sheetDetentHaptics } from "@/ui/sheet";
import { THEME } from "@/ui/tokens";

describe("sheet", () => {
  it.each(["light", "dark"] as const)(
    "is a native formSheet resting at its detents, with the grabber on iOS, on the %s page",
    (scheme) => {
      expect(sheet([0.6, 1], THEME[scheme])).toEqual({
        presentation: "formSheet",
        animation: "default",
        sheetAllowedDetents: [0.6, 1],
        sheetGrabberVisible: true,
        sheetExpandsWhenScrolledToEdge: true,
        contentStyle: { backgroundColor: THEME[scheme].ink.bg },
      });
    },
  );

  it("has no grabber on Android", () => {
    const android = jest.replaceProperty(Platform, "OS", "android");
    try {
      expect(sheet([1], THEME.light)).toMatchObject({ presentation: "formSheet", sheetGrabberVisible: false });
    } finally {
      android.restore();
    }
  });
});

describe("sheetDetentHaptics", () => {
  const count = (Haptics as unknown as { __count: (kind: string) => number }).__count;
  const settle = (key: string, index: number, stable = true) =>
    sheetDetentHaptics({ route: { key } }).sheetDetentChange({ data: { index, stable } });

  it("taps once when a sheet settles at another detent", () => {
    settle("held-1", 1);
    expect(count("impact:light")).toBe(1);
    settle("held-1", 0);
    expect(count("impact:light")).toBe(2);
  });

  it("is silent while dragging, on the first settle at the opening detent and when it settles back", () => {
    settle("held-2", 1, false);
    settle("held-2", 0);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    settle("held-2", 1);
    settle("held-2", 1);
    expect(count("impact:light")).toBe(1);
  });

  it("keeps each sheet's detent apart", () => {
    settle("capture-1", 1);
    settle("capture-2", 1);
    expect(count("impact:light")).toBe(2);
  });
});
