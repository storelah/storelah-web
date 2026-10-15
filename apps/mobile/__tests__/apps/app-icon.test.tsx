import { render, screen } from "@testing-library/react-native";
import { Image } from "expo-image";

import { APP_ICON_KEYS } from "@storelah/shared/app/app-icons";

import { APP_ICON_SOURCES } from "../../assets/app-icons";
import { AppIcon, type AppIconApp } from "@/features/apps/AppIcon";

// The icon is decorative (hidden from accessibility), so read the expo-image element it renders.
const drawn = (app: AppIconApp) => {
  const { UNSAFE_getByType, unmount } = render(<AppIcon app={app} size={40} />);
  const props = { ...UNSAFE_getByType(Image).props } as { source: unknown; testID: string; style: { width: number } };
  unmount();
  return props;
};

describe("AppIcon", () => {
  it.each(APP_ICON_KEYS)("draws %s from its bundled render", (key) => {
    const img = drawn({ slug: "a", name: "Anything", icon: key });
    expect(img.source).toBeDefined();
    expect(img.source).toBe(APP_ICON_SOURCES[key]);
    expect(img.testID).toBe(`app-icon-${key}`);
    expect(img.style.width).toBe(40);
  });

  it("falls back for an unknown key: a retired icon's successor, a name hint, else the star", () => {
    expect(drawn({ slug: "a", name: "Thing", icon: "no-such-icon" }).source).toBe(APP_ICON_SOURCES.star);
    expect(drawn({ slug: "b", name: "Monthly budget", icon: null }).source).toBe(APP_ICON_SOURCES.wallet);
    expect(drawn({ slug: "c", name: "x", icon: "receipt" }).source).toBe(APP_ICON_SOURCES.invoice);
  });

  it("stays out of the accessibility tree", () => {
    render(<AppIcon app={{ slug: "a", name: "Gym", icon: "dumbbell" }} />);
    expect(screen.queryByTestId("app-icon-dumbbell")).toBeNull();
    expect(screen.getByTestId("app-icon-dumbbell", { includeHiddenElements: true })).toBeTruthy();
  });
});
