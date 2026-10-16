// An app's home-screen icon (web AppIcon.tsx): the 3D render for its stored icon, or the nearest one appIconOf picks
// for an unknown, retired or missing key. Decorative: the card or row around it carries the name.
import { Image } from "expo-image";

import { appIconOf } from "@storelah/shared/app/app-icons";

import { APP_ICON_SOURCES } from "../../../assets/app-icons";

export type AppIconApp = { slug: string; name: string; icon?: string | null };

export function AppIcon({ app, size = 60 }: { app: AppIconApp; size?: number }) {
  const { icon } = appIconOf(app);
  return (
    <Image
      testID={`app-icon-${icon}`}
      source={APP_ICON_SOURCES[icon]}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
