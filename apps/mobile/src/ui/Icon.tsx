// Icons by name. Each one is imported from its own subpath: Metro does not tree-shake, and the package index pulls
// in every icon.
import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import AiNetworkIcon from "@hugeicons/core-free-icons/AiNetworkIcon";
import Alert02Icon from "@hugeicons/core-free-icons/Alert02Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowDown02Icon from "@hugeicons/core-free-icons/ArrowDown02Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import ArrowUp02Icon from "@hugeicons/core-free-icons/ArrowUp02Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import CheckmarkCircle02Icon from "@hugeicons/core-free-icons/CheckmarkCircle02Icon";
import CheckmarkSquare02Icon from "@hugeicons/core-free-icons/CheckmarkSquare02Icon";
import CircleIcon from "@hugeicons/core-free-icons/CircleIcon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import Comment01Icon from "@hugeicons/core-free-icons/Comment01Icon";
import DashboardSquare01Icon from "@hugeicons/core-free-icons/DashboardSquare01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import Edit02Icon from "@hugeicons/core-free-icons/Edit02Icon";
import FireIcon from "@hugeicons/core-free-icons/FireIcon";
import GpsSignal01Icon from "@hugeicons/core-free-icons/GpsSignal01Icon";
import HelpCircleIcon from "@hugeicons/core-free-icons/HelpCircleIcon";
import InformationCircleIcon from "@hugeicons/core-free-icons/InformationCircleIcon";
import Location01Icon from "@hugeicons/core-free-icons/Location01Icon";
import Logout01Icon from "@hugeicons/core-free-icons/Logout01Icon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import MicOff01Icon from "@hugeicons/core-free-icons/MicOff01Icon";
import MinusSignIcon from "@hugeicons/core-free-icons/MinusSignIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Notification01Icon from "@hugeicons/core-free-icons/Notification01Icon";
import PaintBoardIcon from "@hugeicons/core-free-icons/PaintBoardIcon";
import PauseIcon from "@hugeicons/core-free-icons/PauseIcon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import RefreshIcon from "@hugeicons/core-free-icons/RefreshIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Settings01Icon from "@hugeicons/core-free-icons/Settings01Icon";
import Sent02Icon from "@hugeicons/core-free-icons/Sent02Icon";
import Share01Icon from "@hugeicons/core-free-icons/Share01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TextFontIcon from "@hugeicons/core-free-icons/TextFontIcon";
import GridTableIcon from "@hugeicons/core-free-icons/GridTableIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import Undo02Icon from "@hugeicons/core-free-icons/Undo02Icon";
import UserIcon from "@hugeicons/core-free-icons/UserIcon";
import VoiceIcon from "@hugeicons/core-free-icons/VoiceIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";

import { toneColor, useAppTheme, useInk, type Tone } from "./tokens";

export const ICONS = {
  add: Add01Icon,
  ai: AiNetworkIcon,
  alert: Alert02Icon,
  apps: DashboardSquare01Icon,
  arrowUp: ArrowUp02Icon,
  arrowDown: ArrowDown02Icon,
  arrowUpRight: ArrowUpRight01Icon,
  back: ArrowLeft01Icon,
  calendar: Calendar03Icon,
  check: Tick02Icon,
  checkbox: CheckmarkSquare02Icon,
  checkCircle: CheckmarkCircle02Icon,
  chevronDown: ArrowDown01Icon,
  chevronRight: ArrowRight01Icon,
  chats: Comment01Icon,
  circle: CircleIcon,
  clock: Clock01Icon,
  close: Cancel01Icon,
  delete: Delete02Icon,
  drag: DragDropVerticalIcon,
  edit: Edit02Icon,
  error: CancelCircleIcon,
  fire: FireIcon,
  help: HelpCircleIcon,
  info: InformationCircleIcon,
  locate: GpsSignal01Icon,
  mapPin: Location01Icon,
  mic: Mic01Icon,
  micOff: MicOff01Icon,
  minus: MinusSignIcon,
  more: MoreHorizontalIcon,
  moveEarlier: ArrowUp02Icon,
  moveLater: ArrowDown02Icon,
  notifications: Notification01Icon,
  palette: PaintBoardIcon,
  pause: PauseIcon,
  play: PlayIcon,
  profile: UserIcon,
  refresh: RefreshIcon,
  search: Search01Icon,
  send: Sent02Icon,
  settings: Settings01Icon,
  share: Share01Icon,
  signOut: Logout01Icon,
  table: GridTableIcon,
  tag: Tag01Icon,
  text: TextFontIcon,
  undo: Undo02Icon,
  voice: VoiceIcon,
} as const;

export type IconName = keyof typeof ICONS;

export const ICON_SIZE = 20;

/**
 * An icon's stroke when its caller gives none (round 60, Phosphor Regular's weight): 1.25 at 20 pt and under, 1.5 above
 * (24 pt).
 */
export function iconStroke(size: number): number {
  return size <= 20 ? 1.25 : 1.5;
}

export type IconProps = {
  name: IconName;
  size?: number;
  tone?: Tone;
  /** A colour outside the tones, which wins over `tone`: the brand's ink on a pick list's tick. */
  color?: string;
  /** Its stroke; by default `iconStroke(size)`. */
  strokeWidth?: number;
  /** Only for an icon that carries meaning on its own; icons beside a label stay hidden from assistive tech. */
  accessibilityLabel?: string;
};

export function Icon({ name, size = ICON_SIZE, tone = "ink", color, strokeWidth, accessibilityLabel }: IconProps) {
  const theme = useAppTheme();
  const ink = useInk();
  const labelled = accessibilityLabel != null;
  return (
    <HugeiconsIcon
      icon={ICONS[name]}
      size={size}
      strokeWidth={strokeWidth ?? iconStroke(size)}
      color={color ?? toneColor(tone, theme, ink)}
      accessible={labelled}
      accessibilityRole={labelled ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={labelled ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={!labelled}
    />
  );
}
