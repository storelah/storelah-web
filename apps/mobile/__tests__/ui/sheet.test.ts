import { Platform } from "react-native";

import { sheet } from "@/ui/sheet";
import { COLORS } from "@/ui/tokens";

describe("sheet", () => {
  it("is a native formSheet resting at its detents, with the grabber on iOS", () => {
    expect(sheet([0.6, 1])).toEqual({
      presentation: "formSheet",
      sheetAllowedDetents: [0.6, 1],
      sheetGrabberVisible: true,
      sheetExpandsWhenScrolledToEdge: true,
      contentStyle: { backgroundColor: COLORS.bg },
    });
  });

  it("has no grabber on Android", () => {
    const android = jest.replaceProperty(Platform, "OS", "android");
    try {
      expect(sheet([1])).toMatchObject({ presentation: "formSheet", sheetGrabberVisible: false });
    } finally {
      android.restore();
    }
  });
});
