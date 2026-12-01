// Settings › Appearance (ui/appearance.ts): System by default, kept in kv per device, handed to the system with
// Appearance.setColorScheme ("unspecified" for System), and the scheme every themed look reads (useScheme, useTheme,
// useSchemed). Also the kv sweep of keys an older build left (lib/kv.ts dropRetiredKeys).
import { act, renderHook } from "@testing-library/react-native";
import { Storage } from "expo-sqlite/kv-store";
import { Appearance } from "react-native";

import { dropRetiredKeys, kv } from "@/lib/kv";
import { applyAppearance, getAppearance, readStored, setAppearance, useAppearance, useScheme } from "@/ui/appearance";
import { DOCK, THEME, useSchemed, useTheme } from "@/ui/tokens";

const setScheme = jest.spyOn(Appearance, "setColorScheme").mockImplementation(() => {});

afterEach(() => {
  act(() => setAppearance("system"));
  setScheme.mockClear();
});

describe("Appearance", () => {
  it("is System until chosen, and System follows the phone", () => {
    expect(getAppearance()).toBe("system");
    applyAppearance();
    expect(setScheme).toHaveBeenLastCalledWith("unspecified");
    expect(renderHook(() => useScheme()).result.current).toBe("light");
  });

  it("stores a choice, hands it to the system and redraws what reads it", () => {
    const { result } = renderHook(() => ({
      choice: useAppearance(),
      scheme: useScheme(),
      theme: useTheme(),
      dock: useSchemed(DOCK),
    }));
    act(() => setAppearance("dark"));
    expect(kv.get("storelah:appearance")).toBe("dark");
    expect(setScheme).toHaveBeenLastCalledWith("dark");
    expect(result.current).toEqual({ choice: "dark", scheme: "dark", theme: THEME.dark, dock: DOCK.dark });
    act(() => setAppearance("light"));
    expect(setScheme).toHaveBeenLastCalledWith("light");
    expect(result.current.theme).toBe(THEME.light);
  });

  // A fresh module registry, as at launch: the stored value is written through that registry's kv-store first.
  const atLaunch = (stored: unknown) => {
    let choice: string | undefined;
    jest.isolateModules(() => {
      const store = require("expo-sqlite/kv-store") as typeof import("expo-sqlite/kv-store");
      store.Storage.setItemSync("storelah:appearance", JSON.stringify(stored));
      choice = (require("@/ui/appearance") as typeof import("@/ui/appearance")).getAppearance();
    });
    return choice;
  };

  it("reads the stored choice when the module loads", () => {
    expect(atLaunch("dark")).toBe("dark");
  });

  it("treats an unknown stored value as System", () => {
    expect(atLaunch("sepia")).toBe("system");
  });

  it("starts on System when kv throws as it loads, never failing the module", () => {
    expect(
      readStored(() => {
        throw new Error("disk I/O error");
      }),
    ).toBe("system");
    let choice: string | undefined;
    jest.isolateModules(() => {
      const store = require("expo-sqlite/kv-store") as typeof import("expo-sqlite/kv-store");
      // Once: the store's own mock keeps working for what comes after.
      jest.spyOn(store.Storage, "getItemSync").mockImplementationOnce(() => {
        throw new Error("disk I/O error");
      });
      choice = (require("@/ui/appearance") as typeof import("@/ui/appearance")).getAppearance();
    });
    expect(choice).toBe("system");
  });

  it("still applies a choice kv can't keep", () => {
    jest.spyOn(Storage, "setItemSync").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    act(() => setAppearance("dark"));
    expect(setScheme).toHaveBeenLastCalledWith("dark");
    expect(getAppearance()).toBe("dark");
  });
});

describe("retired kv keys", () => {
  it("drops the old Voice screen's speech settings and nothing else", () => {
    Storage.setItemSync("storelah:voiceSpeech", JSON.stringify({ voices: {} }));
    kv.set("storelah:onboarded", true);
    dropRetiredKeys();
    expect(Storage.getItemSync("storelah:voiceSpeech")).toBeNull();
    expect(kv.get("storelah:onboarded")).toBe(true);
  });
});
