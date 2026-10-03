/**
 * An app's home-screen icon: a white glyph on a flat coloured rounded square, drawn like an iOS app icon
 * (corners at ~22.5% of the size, a hairline inner edge).
 * The glyphs are Hugeicons; the keys and colours live in src/lib/app-icons.ts.
 */
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Airplane01Icon,
  AnalyticsUpIcon,
  Apple01Icon,
  Award01Icon,
  BabyBoyDressIcon,
  Book02Icon,
  Briefcase01Icon,
  Calendar03Icon,
  Camera01Icon,
  Car01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Coffee02Icon,
  CreditCardIcon,
  DropletIcon,
  Dumbbell01Icon,
  FavouriteIcon,
  FireIcon,
  GameController01Icon,
  GiftIcon,
  GlobalIcon,
  Home01Icon,
  Invoice01Icon,
  LaptopIcon,
  Leaf01Icon,
  LightbulbIcon,
  Medicine02Icon,
  Money03Icon,
  Moon02Icon,
  MortarboardIcon,
  MusicNote01Icon,
  Note01Icon,
  PaintBoardIcon,
  PawPrintIcon,
  PiggyBankIcon,
  Plant02Icon,
  ReceiptDollarIcon,
  Restaurant01Icon,
  ShoppingBag02Icon,
  StarIcon,
  Sun03Icon,
  Target02Icon,
  UserIcon,
  Wallet01Icon,
  WorkoutRunIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { ICON_COLORS, type AppIconKey, type IconColorKey } from "@/lib/app-icons";
import { cx } from "@/components/ui";

export const APP_ICON_GLYPHS: Record<AppIconKey, IconSvgElement> = {
  wallet: Wallet01Icon,
  money: Money03Icon,
  card: CreditCardIcon,
  receipt: ReceiptDollarIcon,
  piggy_bank: PiggyBankIcon,
  chart: AnalyticsUpIcon,
  shopping: ShoppingBag02Icon,
  invoice: Invoice01Icon,
  dumbbell: Dumbbell01Icon,
  run: WorkoutRunIcon,
  heart: FavouriteIcon,
  pill: Medicine02Icon,
  sleep: Moon02Icon,
  water: DropletIcon,
  food: Restaurant01Icon,
  coffee: Coffee02Icon,
  apple: Apple01Icon,
  home: Home01Icon,
  plant: Plant02Icon,
  pet: PawPrintIcon,
  baby: BabyBoyDressIcon,
  car: Car01Icon,
  plane: Airplane01Icon,
  gift: GiftIcon,
  calendar: Calendar03Icon,
  clock: Clock01Icon,
  check: CheckmarkCircle02Icon,
  briefcase: Briefcase01Icon,
  book: Book02Icon,
  graduation: MortarboardIcon,
  note: Note01Icon,
  lightbulb: LightbulbIcon,
  laptop: LaptopIcon,
  target: Target02Icon,
  trophy: Award01Icon,
  star: StarIcon,
  music: MusicNote01Icon,
  camera: Camera01Icon,
  game: GameController01Icon,
  palette: PaintBoardIcon,
  tool: Wrench01Icon,
  leaf: Leaf01Icon,
  sun: Sun03Icon,
  fire: FireIcon,
  globe: GlobalIcon,
  user: UserIcon,
};

/** `size` in px; the glyph is ~52% of it, as on iOS. */
export function AppIcon({ icon, color, size = 60, className }: { icon: AppIconKey; color: IconColorKey; size?: number; className?: string }) {
  const c = ICON_COLORS[color];
  return (
    <span
      aria-hidden
      className={cx("relative inline-flex shrink-0 items-center justify-center overflow-hidden text-white", className)}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        background: c.fill,
        // A hairline inner edge (a border, not a shadow: the design system has no shadows).
        boxShadow: "inset 0 0 0 0.5px rgb(0 0 0 / 0.08)",
      }}
    >
      <HugeiconsIcon icon={APP_ICON_GLYPHS[icon]} size={Math.round(size * 0.52)} strokeWidth={1.7} />
    </span>
  );
}
