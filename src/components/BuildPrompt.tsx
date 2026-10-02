"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Airplane01Icon,
  ArrowUp02Icon,
  Book02Icon,
  Cancel01Icon,
  Car01Icon,
  CheckmarkSquare02Icon,
  Delete02Icon,
  DropletIcon,
  Dumbbell01Icon,
  Medicine02Icon,
  Moon02Icon,
  PencilEdit02Icon,
  PiggyBankIcon,
  Plant02Icon,
  PlusSignIcon,
  Restaurant01Icon,
  Table01Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons";
import { BuildChat } from "@/components/BuildChat";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PrereleaseCard } from "@/components/auth/PrereleaseCard";
import ParticleText from "@/components/reactbits/ParticleText";
import ShinyText from "@/components/reactbits/ShinyText";
import { cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import type { BuildChatMessage } from "@/lib/ai/build-chat";
import type { FieldType } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";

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
  {
    label: "Reading list",
    icon: Book02Icon,
    prompt:
      "Books I'm reading: title, author, status (want to read, reading, finished), rating out of 5 and the date I finished. Count of books finished this year.",
  },
  {
    label: "Savings goals",
    icon: PiggyBankIcon,
    prompt: "Savings goals: goal name, target amount, amount saved so far and the target date. Show total saved and progress per goal.",
  },
  {
    label: "Car upkeep",
    icon: Car01Icon,
    prompt: "Car maintenance log: service type (petrol, service, tyres, repair), cost, mileage and date. Monthly cost chart.",
  },
  {
    label: "Medication",
    icon: Medicine02Icon,
    prompt: "Medication log: medicine name, dose, time taken and whether I took it on schedule. Calendar of days with missed doses.",
  },
  {
    label: "Sleep",
    icon: Moon02Icon,
    prompt: "Sleep tracker: bedtime, wake time, hours slept and how rested I feel (poor, okay, good). Average hours this week.",
  },
  {
    label: "Plant care",
    icon: Plant02Icon,
    prompt: "Plant care: plant name, what I did (water, fertilise, repot), and the date. Calendar of care days.",
  },
  {
    label: "Water intake",
    icon: DropletIcon,
    prompt: "Water intake: amount in ml and the time. Total today and a daily chart for the week.",
  },
  {
    label: "Trip planner",
    icon: Airplane01Icon,
    prompt: "Trip expenses: item, amount, category (flights, stay, food, transport, activities) and the day of the trip. Total per category.",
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

/** Textarea grows from MIN_HEIGHT (two lines) to MAX_HEIGHT, then scrolls. */
const MIN_HEIGHT = 76;
const MAX_HEIGHT = 268;

/** Where a prompt waits while the user is away signing in with Google. */
const DRAFT_KEY = "storelah:draft";

export type SavedConversation = { id: string; messages: BuildChatMessage[] };
export type RecentConversation = { id: string; title: string; updatedAt: Date | string };

/**
 * The home page. Before the first message: heading, prompt bar, "Create your table", example prompts and
 * recent conversations. Once a message is sent it becomes a chat: the heading says what is happening,
 * the conversation fills the page, and the prompt bar sticks to the bottom of the screen. The conversation
 * is saved by the server after each reply and its id is put in the URL (/?c=<id>), so it can be reopened.
 */
export function BuildPrompt({
  model,
  signedIn,
  admitted,
  conversation,
  recent = [],
}: {
  model: string;
  signedIn: boolean;
  admitted: boolean;
  /** A saved conversation to continue (from /?c=<id>). */
  conversation?: SavedConversation | null;
  recent?: RecentConversation[];
}) {
  const router = useRouter();
  const ids = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const [gate, setGate] = useState<"login" | "code" | null>(null);
  // Signed in but not admitted: the code card opens by itself until dismissed.
  const [codeDismissed, setCodeDismissed] = useState(false);
  const codeOpen = gate === "code" || (signedIn && !admitted && !codeDismissed);
  const nextId = useRef(2);
  // Back from Google the prompt is restored from the draft (not sent) until the user edits it.
  const draft = useStoredValue("session", DRAFT_KEY);
  const [typed, setText] = useState<string | null>(null);
  const text = typed ?? draft ?? "";
  // The conversation with the builder (src/lib/ai/build-chat.ts). A tapped answer to a question is sent on by itself.
  // Its id is made here so the URL can name it from the first message; the server saves it under that id.
  const [chatId, setChatId] = useState(() => conversation?.id ?? crypto.randomUUID());
  const { messages, sendMessage, addToolOutput, status, error } = useChat<BuildChatMessage>({
    id: chatId,
    messages: chatId === conversation?.id ? conversation.messages : undefined,
    transport: new DefaultChatTransport({ api: "/api/build" }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const busy = status === "submitted" || status === "streaming";
  const chatting = messages.length > 0;
  const built = messages.some((m) => m.parts.some((p) => p.type === "tool-build_app" && p.state === "output-available"));
  const heading = !chatting ? "What's your new app like?" : built ? "Your new app is ready" : "Creating your new app";
  const [tableOpen, setTableOpen] = useState(false);
  const [tableName, setTableName] = useState("");
  const [fields, setFields] = useState<DraftField[]>([{ id: 1, name: "", type: "text" }]);

  const table = tableOpen && (tableName.trim() || fields.some((f) => f.name.trim())) ? { name: tableName, fields } : null;
  const prompt = compose(text, table);
  // A first request needs a sentence; a reply in the conversation can be a single word.
  const canSend = prompt.length >= (messages.length ? 1 : 5) && !busy;

  async function build(e?: FormEvent) {
    e?.preventDefault();
    if (!canSend) return;
    // Gate: Google sign-in, then the pre-release code. The prompt stays in the bar throughout.
    if (!signedIn) {
      writeStored("session", DRAFT_KEY, prompt);
      setGate("login");
      return;
    }
    if (!admitted) {
      setGate("code");
      return;
    }
    if (!chatting) window.history.replaceState(null, "", `/?c=${chatId}`);
    stick.current = true;
    void sendMessage({ text: prompt });
    setText("");
    setTableOpen(false);
    writeStored("session", DRAFT_KEY, null);
  }

  function newChat() {
    window.history.replaceState(null, "", "/");
    setChatId(crypto.randomUUID());
    setText("");
    input.current?.focus();
  }

  // Follow the conversation as it grows, unless the person has scrolled up to read.
  const end = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      stick.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (chatting && stick.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, chatting]);

  // A hidden copy of the text measures how tall the textarea should be, so its height can animate.
  useEffect(() => {
    const el = mirror.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, el.offsetHeight))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void build();
    }
  }

  function updateField(id: number, patch: Partial<DraftField>) {
    setFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  const form = (
    <form onSubmit={build} className="rounded-[var(--radius-xl)] border border-line bg-bg transition focus-within:border-line-strong">
      <div className="relative">
        <div
          ref={mirror}
          aria-hidden
          className="pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap break-words px-6 pb-2 pt-5 text-base leading-6"
        >
          {text + "\u200b"}
        </div>
        <textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder={messages.length ? "Reply, or ask for another view…" : "A gym log, a budget, a reading list…"}
          aria-label="Describe your app"
          style={{ height }}
          className={cx(
            "block w-full resize-none bg-transparent px-6 pb-2 pt-5 text-base leading-6 text-ink outline-none transition-[height] duration-300 ease-out placeholder:text-ink-3",
            height >= MAX_HEIGHT ? "overflow-y-auto" : "overflow-hidden",
          )}
        />
      </div>
      <div className="flex items-center gap-3 px-3 pb-3">
        <button
          type="button"
          hidden={chatting}
          onClick={() => setTableOpen((o) => !o)}
          aria-label={tableOpen ? "Close table" : "Create your table"}
          aria-expanded={tableOpen}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink transition hover:bg-surface"
        >
          <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.8} className={cx("transition-transform duration-300", tableOpen && "rotate-45")} />
        </button>
        <span className={cx("min-w-0 flex-1 truncate text-sm", chatting && "pl-3")} title="Model that builds the app">
          <ShinyText text={model} color="#a1a1aa" shineColor="#0a0a0a" speed={3} delay={1} />
        </span>
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Build"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-bg transition hover:bg-ink-2 active:scale-95 disabled:bg-surface-2 disabled:text-ink-3"
        >
          {busy ? <span className="h-3 w-3 rounded-[3px] bg-current" /> : <HugeiconsIcon icon={ArrowUp02Icon} size={20} strokeWidth={2} />}
        </button>
      </div>
    </form>
  );

  return (
    <div className={cx("mx-auto w-full max-w-[760px] text-left", chatting && "-mb-32 flex min-h-[calc(100dvh-6.5rem)] flex-col")}>
      <div className={cx("relative text-center", chatting ? "pb-1" : "pb-6")}>
        <div role="heading" aria-level={1}>
          <ParticleText
            text={heading}
            fontSize={chatting ? "clamp(1.5rem, 4vw, 2rem)" : "clamp(2.25rem, 5.5vw, 3.25rem)"}
            fontWeight={400}
            color="#0a0a0a"
            highlightColor="#8b8b94"
            glow={false}
            particleSize={chatting ? 1.6 : 2.2}
            density={2}
            scatter={120}
            pointerRepel={24}
            repelRadius={80}
            // Important: the component's own h-full would otherwise win on phones and draw a 0px canvas.
            className={chatting ? "h-12! min-h-0! sm:h-14!" : "h-20! min-h-0! sm:h-24!"}
          />
        </div>
        {chatting && (
          <button
            type="button"
            onClick={newChat}
            disabled={busy}
            className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-2 text-sm text-ink-2 transition hover:bg-surface hover:text-ink disabled:opacity-40 max-sm:static max-sm:mx-auto max-sm:translate-y-0"
          >
            <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.8} />
            New chat
          </button>
        )}
      </div>

      {chatting ? (
        <>
          <div className="flex-1">
            <BuildChat messages={messages} addToolOutput={addToolOutput} busy={busy} error={error?.message} />
          </div>
          {/* The bar stays at the bottom of the screen while the conversation scrolls behind it. */}
          <div className="sticky bottom-0 z-20 -mx-4 bg-gradient-to-t from-bg from-75% to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8 sm:-mx-6 sm:px-6">
            {form}
          </div>
          {/* Scrolled to as the conversation grows: below the bar, so the newest reply is never hidden behind it. */}
          <div ref={end} />
        </>
      ) : (
        <>
          {form}
          <div className="space-y-3 pt-3">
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
            </div>

            <div className="grid gap-3 pt-3 sm:grid-cols-2 md:grid-cols-3">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setText(ex.prompt);
                    input.current?.focus();
                  }}
                  className="group flex flex-col gap-3 rounded-[var(--radius-lg)] bg-surface/60 p-5 text-left transition-colors duration-200 hover:bg-surface"
                >
                  <HugeiconsIcon icon={ex.icon} size={20} strokeWidth={1.6} className="text-ink-3 transition-colors group-hover:text-ink" />
                  <span className="space-y-1">
                    <span className="block text-sm text-ink">{ex.label}</span>
                    <span className="line-clamp-2 text-xs leading-5 text-ink-3">{ex.prompt}</span>
                  </span>
                </button>
              ))}
            </div>

            {recent.length > 0 && (
              <div className="space-y-1 pt-8">
                <p className="px-2 pb-1 text-xs font-medium text-ink-3">Recent conversations</p>
                {recent.map((c) => (
                  <Link key={c.id} href={`/?c=${c.id}`} className="flex items-baseline justify-between gap-4 rounded-[var(--radius-md)] px-2 py-2.5 transition hover:bg-surface">
                    <span className="min-w-0 truncate text-sm text-ink">{c.title || "Untitled"}</span>
                    <span className="shrink-0 text-xs text-ink-3">{formatDateTime(c.updatedAt, false)}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      <Modal open={gate === "login"} onClose={() => setGate(null)} label="Sign in">
        <div className="space-y-6 text-center">
          <div className="space-y-2">
            <h2 className="text-2xl tracking-tight text-ink">Sign in to build</h2>
            <p className="text-sm text-ink-2">Your prompt stays here while you sign in.</p>
          </div>
          <GoogleButton callbackURL="/" />
        </div>
      </Modal>
      <Modal
        open={codeOpen}
        onClose={() => {
          setGate(null);
          setCodeDismissed(true);
        }}
        label="Pre-release app login"
      >
        <PrereleaseCard
          onAdmitted={() => {
            setGate(null);
            setCodeDismissed(true);
            router.refresh();
            input.current?.focus();
          }}
        />
      </Modal>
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
