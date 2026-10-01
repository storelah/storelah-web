"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowUp02Icon,
  Cancel01Icon,
  CheckmarkSquare02Icon,
  Delete02Icon,
  Dumbbell01Icon,
  PlusSignIcon,
  Restaurant01Icon,
  Table01Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { cx } from "@/components/ui";
import type { FieldType } from "@/lib/db/schema";

const EXAMPLES: { label: string; icon: IconSvgElement; prompt: string }[] = [
  {
    label: "Spending tracker",
    icon: Wallet01Icon,
    prompt:
      "Track my daily spending: what I bought, how much, category and whether I paid cash, card or e-wallet. Show this month's total and a chart by category.",
  },
  {
    label: "Gym log",
    icon: Dumbbell01Icon,
    prompt: "A gym log: exercise, weight in kg, sets, reps and the muscle group. Weekly volume chart and a calendar of workout days.",
  },
  {
    label: "Meal planner",
    icon: Restaurant01Icon,
    prompt: "Meal prep planner: meal name, meal type (breakfast, lunch, dinner, snack), calories and the day I plan to eat it.",
  },
  {
    label: "Work to-dos",
    icon: CheckmarkSquare02Icon,
    prompt: "Work to-dos with a title, priority (low, medium, high), due date and whether it is done. Show open items and a count due this week.",
  },
];

const TYPE_LABEL: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  currency: "Money",
  date: "Date",
  datetime: "Date & time",
  boolean: "Yes / no",
  select: "Choice",
};

const FIELD_TYPES = Object.keys(TYPE_LABEL) as FieldType[];

const STEPS = ["Reading your request", "Designing tables and fields", "Choosing components", "Validating", "Saving"];

type DraftField = { id: number; name: string; type: FieldType };

/** Folds the hand-made table into the prompt so the model builds exactly that. */
function compose(text: string, table: { name: string; fields: DraftField[] } | null) {
  const base = text.trim();
  if (!table) return base;
  const cols = table.fields.filter((f) => f.name.trim()).map((f) => `${f.name.trim()} (${TYPE_LABEL[f.type].toLowerCase()})`);
  const name = table.name.trim() || "Entries";
  const spec = `A table called "${name}"${cols.length ? ` with the fields ${cols.join(", ")}` : ""}.`;
  return base ? `${base}\n\n${spec}` : `Track ${name.toLowerCase()}. ${spec}`;
}

/** Heading, bar, then rows; the bar sits in the vertical middle of whatever height the parent gives it. */
export function BuildPrompt({ title }: { title: ReactNode }) {
  const router = useRouter();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(2);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [tableName, setTableName] = useState("");
  const [fields, setFields] = useState<DraftField[]>([{ id: 1, name: "", type: "text" }]);

  const table = tableOpen && (tableName.trim() || fields.some((f) => f.name.trim())) ? { name: tableName, fields } : null;
  const prompt = compose(text, table);
  const canSend = prompt.length >= 5 && !busy;

  async function build(e?: FormEvent) {
    e?.preventDefault();
    if (!canSend) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch("/api/apps/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "failed");
      setDone(`Built in ${(json.ms / 1000).toFixed(1)} s`);
      router.push(`/apps?new=${encodeURIComponent(json.slug)}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function updateField(id: number, patch: Partial<DraftField>) {
    setFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  return (
    <div className="mx-auto grid w-full max-w-[720px] flex-1 grid-rows-[1fr_auto_1fr] text-left">
      <div className="self-end pb-10 text-center">{title}</div>
      <form
        onSubmit={build}
        className="flex items-center gap-2 rounded-[var(--radius-pill)] border border-line bg-bg py-2 pl-2 pr-2 transition focus-within:border-line-strong"
      >
        <button
          type="button"
          onClick={() => setTableOpen((o) => !o)}
          aria-label={tableOpen ? "Close table" : "Create your table"}
          aria-expanded={tableOpen}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition hover:bg-surface"
        >
          <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.8} className={cx("transition-transform duration-300", tableOpen && "rotate-45")} />
        </button>
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="A gym log, a budget, a reading list…"
          aria-label="Describe your app"
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-ink outline-none placeholder:text-ink-3"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Build"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition hover:bg-ink-2 active:scale-95 disabled:bg-surface-2 disabled:text-ink-3"
        >
          {busy ? <span className="h-3 w-3 rounded-[3px] bg-current" /> : <HugeiconsIcon icon={ArrowUp02Icon} size={20} strokeWidth={2} />}
        </button>
      </form>

      <div className="space-y-3 self-start pt-3">
        {(busy || done || error) && (
          <div className="flex min-h-6 justify-center px-4 py-2 text-sm text-ink-2">
            {error ? (
              <span className="text-bad">{error}</span>
            ) : (
              <ThoughtLine working={busy} label="Building your app" doneLabel={done ?? "Done"} steps={STEPS} showTimer color="#52525b" glyph="sparkle" />
            )}
          </div>
        )}

        <div className="space-y-1 pt-3">
          <Row icon={Table01Icon} label="Create your table" active={tableOpen} onClick={() => setTableOpen((o) => !o)} onClose={() => setTableOpen(false)} />

          <AnimatePresence initial={false}>
            {tableOpen && (
              <motion.div
                key="table"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ type: "spring", stiffness: 320, damping: 32 }}
                className="overflow-hidden"
              >
                <div className="space-y-3 px-2 pb-4 pt-3">
                  <input
                    value={tableName}
                    onChange={(e) => setTableName(e.target.value)}
                    placeholder="Table name"
                    aria-label="Table name"
                    className="input"
                    autoFocus
                  />
                  {fields.map((f, i) => (
                    <div key={f.id} className="flex items-center gap-2">
                      <input
                        value={f.name}
                        onChange={(e) => updateField(f.id, { name: e.target.value })}
                        placeholder={`Field ${i + 1}`}
                        aria-label={`Field ${i + 1} name`}
                        className="input flex-1"
                      />
                      <label htmlFor={`${ids}-type-${f.id}`} className="sr-only">
                        Field {i + 1} type
                      </label>
                      <div className="w-36 shrink-0">
                        <select
                          id={`${ids}-type-${f.id}`}
                          value={f.type}
                          onChange={(e) =>
                            updateField(f.id, {
                              type: e.target.value as FieldType,
                            })
                          }
                          className="input"
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {TYPE_LABEL[t]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFields((fs) => (fs.length > 1 ? fs.filter((x) => x.id !== f.id) : [{ ...f, name: "", type: "text" }]))}
                        aria-label={`Remove field ${i + 1}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink"
                      >
                        <HugeiconsIcon icon={Delete02Icon} size={18} strokeWidth={1.8} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFields((fs) => [...fs, { id: nextId.current++, name: "", type: "text" }])}
                    className="flex items-center gap-2 rounded-[var(--radius-pill)] px-4 py-2.5 text-sm text-ink-2 transition hover:bg-surface hover:text-ink"
                  >
                    <HugeiconsIcon icon={PlusSignIcon} size={16} strokeWidth={1.8} />
                    Add field
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {!tableOpen &&
            EXAMPLES.map((ex) => (
              <Row
                key={ex.label}
                icon={ex.icon}
                label={ex.label}
                onClick={() => {
                  setText(ex.prompt);
                  input.current?.focus();
                }}
              />
            ))}
        </div>
      </div>
    </div>
  );
}

function Row({ icon, label, active, onClick, onClose }: { icon: IconSvgElement; label: string; active?: boolean; onClick: () => void; onClose?: () => void }) {
  return (
    <div className={cx("group flex items-center rounded-[var(--radius-lg)] transition-colors duration-200", active ? "bg-surface" : "hover:bg-surface/70")}>
      <button
        type="button"
        onClick={onClick}
        aria-expanded={onClose ? active : undefined}
        className={cx(
          "flex flex-1 items-center gap-4 px-5 py-4 text-left text-base transition-colors",
          active ? "text-ink" : "text-ink-3 group-hover:text-ink",
        )}
      >
        <HugeiconsIcon icon={icon} size={22} strokeWidth={1.6} />
        {label}
      </button>
      {active && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="mr-3 flex h-9 w-9 items-center justify-center rounded-full text-ink-2 transition hover:bg-surface-2 hover:text-ink"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.8} />
        </button>
      )}
    </div>
  );
}
