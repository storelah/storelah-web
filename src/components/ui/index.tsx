/**
 * Design-system primitives. Small, composable, no external UI library.
 * Tokens live in src/app/globals.css. Rules: rounded (radius-md and up),
 * no shadows, black ink on white, light grey surfaces for grouping.
 */
import Link from "next/link";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "quiet-danger";
type ButtonSize = "sm" | "md" | "lg";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-[var(--radius-pill)] font-medium whitespace-nowrap transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-surface-2";
const buttonVariant: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink hover:bg-accent-hover",
  secondary: "bg-surface text-ink hover:bg-surface-2",
  ghost: "bg-transparent text-ink-2 hover:bg-surface hover:text-ink",
  danger: "bg-bad text-bg hover:opacity-90",
  // Grey words that turn red on hover: a destructive action that asks before it acts (the red button comes with the question).
  "quiet-danger": "bg-transparent text-ink-2 hover:bg-bad/10 hover:text-bad",
};
const buttonSize: Record<ButtonSize, string> = {
  sm: "h-9 px-4 text-sm",
  md: "h-11 px-5 text-sm",
  lg: "h-12 px-6 text-base",
};

/** The Button look for an element that cannot be a Button or ButtonLink (a plain <a> to an API route or another site). */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cx(buttonBase, buttonVariant[variant], buttonSize[size], className);
}

export function Button({ variant = "primary", size = "md", className, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link className={cx(buttonBase, buttonVariant[variant], buttonSize[size], className)} {...props} />;
}

/**
 * Pill tabs: a track holding padded pills; the active one is the page colour. Shared by the nav and in-page tabs.
 * The track and its resting labels have their own tokens, so a colour template can make the track solid with white labels.
 */
export const segmented = {
  track: "scrollbar-none flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-[var(--radius-pill)] bg-track p-1.5",
  item: (active: boolean) =>
    cx("shrink-0 rounded-[var(--radius-pill)] px-4 py-2 text-sm font-medium whitespace-nowrap transition sm:px-5", active ? "bg-bg text-ink ring-1 ring-line" : "text-track-ink hover:text-track-ink-hover"),
};

/** `stretch`: on a phone the track spans the full width and the pills share it equally, so every tab stays visible. */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
  stretch,
}: {
  items: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  stretch?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={cx(segmented.track, stretch && "max-sm:w-full max-sm:gap-0.5 max-sm:p-1")}>
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          role="tab"
          aria-selected={it.value === value}
          onClick={() => onChange(it.value)}
          className={cx(segmented.item(it.value === value), stretch && "max-sm:flex-1 max-sm:px-1 max-sm:text-[13px]")}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ className, muted, ...props }: ComponentProps<"div"> & { muted?: boolean }) {
  return <div className={cx(muted ? "surface-muted" : "surface", "min-w-0 p-6", className)} {...props} />;
}

export function CardTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="text-base font-normal tracking-tight text-ink">{children}</h3>
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </div>
  );
}

type ChipSize = "xs" | "sm" | "md";
// The 1px border is taken out of the padding so an outlined chip keeps the size a filled one had. A size, not a
// className override: `cx` only joins classes, so a padding passed in would not reliably beat the default one.
const chipSize: Record<ChipSize, string> = {
  xs: "px-[5px] py-px text-[11px]",
  sm: "px-[7px] py-px text-xs",
  md: "px-[9px] py-[3px] text-xs",
};

export function Chip({
  tone = "neutral",
  size = "md",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: "neutral" | "ok" | "warn" | "bad" | "ink"; size?: ChipSize }) {
  // Outlined, never tinted: the page background, a light hairline, and the tone carried by the text alone.
  const tones = {
    neutral: "text-ink-2",
    ok: "text-ok",
    warn: "text-warn",
    bad: "text-bad",
    ink: "text-ink",
  };
  return (
    <span
      className={cx("inline-flex items-center gap-1 rounded-[var(--radius-pill)] border border-line bg-bg font-medium", chipSize[size], tones[tone], className)}
      {...props}
    />
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium text-ink-3">{children}</p>;
}

/** Page heading. Same style as the home page heading: Geist, regular weight, tight tracking. */
export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <h1 className="text-3xl font-normal tracking-tight text-ink sm:text-4xl">{children}</h1>
      {sub && <p className="mt-1 max-w-2xl text-sm text-ink-2">{sub}</p>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="surface-muted flex items-center justify-center px-6 py-10 text-center text-sm text-ink-3">{children}</div>;
}

/**
 * A list with nothing in it yet, said plainly: "Nothing here yet", and under it what fills it (a hint or a link).
 * A new member sees their pages this way before their first app or entry.
 */
export function NothingYet({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-[var(--radius-lg)] border border-dashed border-line px-6 py-14 text-center">
      <p className="text-base font-medium tracking-tight text-ink-2">Nothing here yet</p>
      {children && <p className="max-w-xs text-sm text-ink-3">{children}</p>}
    </div>
  );
}

/** A headline number. Label at the top, number anchored at the bottom: in a bento tile stretched to its row's height it reads as a deliberate tile, not a short card with a gap under it. */
export function Stat({ label, value, sub, className, style }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx("surface flex flex-col p-6", className)} style={style}>
      <Eyebrow>{label}</Eyebrow>
      <div className="mt-auto pt-2">
        <p className="text-3xl font-normal tracking-tight text-ink">{value}</p>
        {sub && <p className="mt-1 text-xs text-ink-3">{sub}</p>}
      </div>
    </div>
  );
}

/** A grey label with a chevron that folds `children` out below it, folded by default ("What will be saved"; the Notifications entry's "View saved data"). */
export function Disclosure({ label, open, onToggle, children }: { label: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <button type="button" onClick={onToggle} aria-expanded={open} className="-mx-1 flex items-center gap-1 rounded-[var(--radius-pill)] px-1 py-1 text-sm text-ink-3 transition hover:text-ink">
        {label}
        <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.8} className={cx("transition-transform", open && "rotate-180")} />
      </button>
      {open && children}
    </div>
  );
}

export { cx };
