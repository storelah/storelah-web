// An app's icon as a line glyph (Home's switcher, beside the selected app's name): the Hugeicon nearest each 3D render
// the apps grid draws (AppIcon), so an app keeps one picture in two weights. Keyed by AppIconKey, so an icon added to
// APP_ICON_KEYS without a glyph here is a type error. Each icon is imported from its own subpath (no tree shaking).
import Analytics01Icon from "@hugeicons/core-free-icons/Analytics01Icon";
import Book02Icon from "@hugeicons/core-free-icons/Book02Icon";
import BulbIcon from "@hugeicons/core-free-icons/BulbIcon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Camera01Icon from "@hugeicons/core-free-icons/Camera01Icon";
import CheckmarkCircle02Icon from "@hugeicons/core-free-icons/CheckmarkCircle02Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import Coffee02Icon from "@hugeicons/core-free-icons/Coffee02Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Dumbbell01Icon from "@hugeicons/core-free-icons/Dumbbell01Icon";
import FavouriteIcon from "@hugeicons/core-free-icons/FavouriteIcon";
import FireIcon from "@hugeicons/core-free-icons/FireIcon";
import GiftIcon from "@hugeicons/core-free-icons/GiftIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import LaptopIcon from "@hugeicons/core-free-icons/LaptopIcon";
import Money03Icon from "@hugeicons/core-free-icons/Money03Icon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import MusicNote01Icon from "@hugeicons/core-free-icons/MusicNote01Icon";
import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import PiggyBankIcon from "@hugeicons/core-free-icons/PiggyBankIcon";
import ShoppingBag01Icon from "@hugeicons/core-free-icons/ShoppingBag01Icon";
import StarIcon from "@hugeicons/core-free-icons/StarIcon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import Target02Icon from "@hugeicons/core-free-icons/Target02Icon";
import UserIcon from "@hugeicons/core-free-icons/UserIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import Wrench01Icon from "@hugeicons/core-free-icons/Wrench01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";

import { appIconOf, type AppIconKey } from "@storelah/shared/app/app-icons";

import type { AppIconApp } from "@/features/apps/AppIcon";
import { toneColor, useAppTheme, useInk, type Tone } from "@/ui/tokens";

const GLYPHS: Record<AppIconKey, typeof Wallet01Icon> = {
  wallet: Wallet01Icon,
  money: Money03Icon,
  card: CreditCardIcon,
  piggy_bank: PiggyBankIcon,
  chart: Analytics01Icon,
  shopping: ShoppingBag01Icon,
  invoice: Invoice01Icon,
  dumbbell: Dumbbell01Icon,
  heart: FavouriteIcon,
  sleep: Moon02Icon,
  coffee: Coffee02Icon,
  gift: GiftIcon,
  calendar: Calendar03Icon,
  clock: Clock01Icon,
  check: CheckmarkCircle02Icon,
  book: Book02Icon,
  note: Note01Icon,
  lightbulb: BulbIcon,
  laptop: LaptopIcon,
  target: Target02Icon,
  star: StarIcon,
  music: MusicNote01Icon,
  camera: Camera01Icon,
  tool: Wrench01Icon,
  sun: Sun03Icon,
  fire: FireIcon,
  user: UserIcon,
};

/** Decorative: the name beside it carries the meaning. */
export function AppGlyph({ app, size = 22, tone = "ink" }: { app: AppIconApp; size?: number; tone?: Tone }) {
  const theme = useAppTheme();
  const ink = useInk();
  return (
    <HugeiconsIcon
      icon={GLYPHS[appIconOf(app).icon]}
      size={size}
      strokeWidth={1.9}
      color={toneColor(tone, theme, ink)}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    />
  );
}
