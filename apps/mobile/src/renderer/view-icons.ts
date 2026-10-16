// The Hugeicons behind each icon name a designed view may use (VIEW_ICONS in @storelah/shared/registry/custom.ts), the
// same icons the web draws (src/lib/registry/view-icons.ts). Keyed by CustomIcon, so a name added to VIEW_ICONS without
// an icon here is a type error. Each one is imported from its own subpath: Metro does not tree-shake the package index.
import Airplane01Icon from "@hugeicons/core-free-icons/Airplane01Icon";
import Alert02Icon from "@hugeicons/core-free-icons/Alert02Icon";
import AnalyticsDownIcon from "@hugeicons/core-free-icons/AnalyticsDownIcon";
import AnalyticsUpIcon from "@hugeicons/core-free-icons/AnalyticsUpIcon";
import Award01Icon from "@hugeicons/core-free-icons/Award01Icon";
import Book02Icon from "@hugeicons/core-free-icons/Book02Icon";
import Briefcase01Icon from "@hugeicons/core-free-icons/Briefcase01Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Car01Icon from "@hugeicons/core-free-icons/Car01Icon";
import Cash01Icon from "@hugeicons/core-free-icons/Cash01Icon";
import CheckmarkCircle02Icon from "@hugeicons/core-free-icons/CheckmarkCircle02Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import CloudAngledRainIcon from "@hugeicons/core-free-icons/CloudAngledRainIcon";
import CloudIcon from "@hugeicons/core-free-icons/CloudIcon";
import Coffee02Icon from "@hugeicons/core-free-icons/Coffee02Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import DropletIcon from "@hugeicons/core-free-icons/DropletIcon";
import Dumbbell01Icon from "@hugeicons/core-free-icons/Dumbbell01Icon";
import FavouriteIcon from "@hugeicons/core-free-icons/FavouriteIcon";
import FireIcon from "@hugeicons/core-free-icons/FireIcon";
import GiftIcon from "@hugeicons/core-free-icons/GiftIcon";
import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import HourglassIcon from "@hugeicons/core-free-icons/HourglassIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import Leaf01Icon from "@hugeicons/core-free-icons/Leaf01Icon";
import Medicine02Icon from "@hugeicons/core-free-icons/Medicine02Icon";
import Money03Icon from "@hugeicons/core-free-icons/Money03Icon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import PiggyBankIcon from "@hugeicons/core-free-icons/PiggyBankIcon";
import Plant02Icon from "@hugeicons/core-free-icons/Plant02Icon";
import ReceiptDollarIcon from "@hugeicons/core-free-icons/ReceiptDollarIcon";
import Restaurant01Icon from "@hugeicons/core-free-icons/Restaurant01Icon";
import StarIcon from "@hugeicons/core-free-icons/StarIcon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import Target02Icon from "@hugeicons/core-free-icons/Target02Icon";
import UserIcon from "@hugeicons/core-free-icons/UserIcon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import WorkoutRunIcon from "@hugeicons/core-free-icons/WorkoutRunIcon";
import type { IconSvgElement } from "@hugeicons/react-native";

import type { CustomIcon } from "@storelah/shared/registry/custom";

export const VIEW_ICON_SVGS: Record<CustomIcon, IconSvgElement> = {
  money: Money03Icon,
  wallet: Wallet01Icon,
  card: CreditCardIcon,
  cash: Cash01Icon,
  receipt: ReceiptDollarIcon,
  invoice: Invoice01Icon,
  piggy_bank: PiggyBankIcon,
  chart_up: AnalyticsUpIcon,
  chart_down: AnalyticsDownIcon,
  target: Target02Icon,
  trophy: Award01Icon,
  star: StarIcon,
  alert: Alert02Icon,
  check: CheckmarkCircle02Icon,
  clock: Clock01Icon,
  hourglass: HourglassIcon,
  calendar: Calendar03Icon,
  fire: FireIcon,
  sun: Sun03Icon,
  moon: Moon02Icon,
  cloud: CloudIcon,
  rain: CloudAngledRainIcon,
  droplet: DropletIcon,
  leaf: Leaf01Icon,
  plant: Plant02Icon,
  run: WorkoutRunIcon,
  dumbbell: Dumbbell01Icon,
  heart: FavouriteIcon,
  pill: Medicine02Icon,
  food: Restaurant01Icon,
  coffee: Coffee02Icon,
  book: Book02Icon,
  car: Car01Icon,
  plane: Airplane01Icon,
  home: Home01Icon,
  gift: GiftIcon,
  user: UserIcon,
  briefcase: Briefcase01Icon,
};
