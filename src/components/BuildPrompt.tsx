"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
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
import { ModelPicker } from "@/components/ModelPicker";
import type { BuildModelId, BuildModelOffer } from "@/lib/ai/models";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PrereleaseCard } from "@/components/auth/PrereleaseCard";
import ParticleText from "@/components/reactbits/ParticleText";
import { cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import { announceConversation, conversationTitle } from "@/lib/conversation-events";
import type { BuildChatMessage } from "@/lib/ai/build-chat";
import type { FieldType } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";

/**
 * Ready-made starts, written as the person would say them: the pain point first, with their own numbers where a
 * rule depends on them (an income and a share, a target), and a gap where the chat should ask (a gym's training split).
 * The build chat reasons from the need (PROMPTS-SHARED/NEED) and asks only what is missing.
 */
const EXAMPLES: { label: string; icon: IconSvgElement; prompt: string }[] = [
  {
    label: "Spending tracker",
    icon: Wallet01Icon,
    prompt:
      "I keep running out of money before the month ends. I earn about RM4,000 and want to spend no more than 30% of it. Give me a daily limit that goes red when I go over and green when I'm within, and show where my money goes by category.",
  },
  {
    label: "Gym log",
    icon: Dumbbell01Icon,
    prompt: "I want to see which muscle groups I've actually trained and how often I make it to the gym, so I stop skipping days and keep a streak going.",
  },
  {
    label: "Meal planner",
    icon: Restaurant01Icon,
    prompt: "I want to plan my meals for the week and stay around 1,800 calories a day, without counting everything by hand.",
  },
  {
    label: "Work to-dos",
    icon: CheckmarkSquare02Icon,
    prompt: "Things keep slipping past their due date at work. I want to see what's overdue and what's due this week at a glance, most urgent first.",
  },
  {
    label: "Reading list",
    icon: Book02Icon,
    prompt:
      "I want to read 20 books this year. Show me if I'm on pace, what I'm reading now and what's next on my list.",
  },
  {
    label: "Savings goals",
    icon: PiggyBankIcon,
    prompt: "I'm saving for a few things at once and lose track of which goal is falling behind its target date.",
  },
  {
    label: "Car upkeep",
    icon: Car01Icon,
    prompt: "I never remember when my car is due for its next service, and I don't know what the car really costs me each month.",
  },
  {
    label: "Medication",
    icon: Medicine02Icon,
    prompt: "I sometimes miss my doses. I want to see today's doses in order, which ones I've taken, and the days I missed any.",
  },
  {
    label: "Sleep",
    icon: Moon02Icon,
    prompt: "I feel tired most mornings. I want to know if I'm really getting 8 hours a night and spot my short nights.",
  },
  {
    label: "Plant care",
    icon: Plant02Icon,
    prompt: "I forget which plants need water. Each plant needs it at a different interval, and I want to see which ones are due today.",
  },
  {
    label: "Water intake",
    icon: DropletIcon,
    prompt: "I want to drink 2 litres of water a day and see how close I am today, plus how I did this week.",
  },
  {
    label: "Trip planner",
    icon: Airplane01Icon,
    prompt: "I'm going on a trip with a RM3,000 budget. I want to see how much is left as I spend, what goes on stay, food and transport, and get warned before I overspend.",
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
/** The model last picked in the prompt bar, remembered in this browser. */
const MODEL_KEY = "storelah:build-model";

function storedModel(): string | null {
  try {
    return window.localStorage.getItem(MODEL_KEY);
  } catch {
    return null;
  }
}

/**
 * The model the picker shows: the one last picked while an admin still offers it, else the server's default (what a
 * request without a model builds on), else the first offered; null when none is offered (the server then builds on
 * its env default and the picker is hidden).
 */
function modelFor(stored: string | null | undefined, offer: BuildModelOffer): BuildModelId | null {
  const { models, default: fallback } = offer;
  const picked = models.find((id) => id === stored);
  return picked ?? (fallback && models.includes(fallback) ? fallback : (models[0] ?? null));
}

export type SavedConversation = { id: string; messages: BuildChatMessage[] };
export type RecentConversation = { id: string; title: string; updatedAt: Date | string };

/**
 * The home page. Before the first message: heading, prompt bar, "Create your table", example prompts,
 * recent conversations and, wider and below them, `templates` (the "Start with a template" shelf). Once a message is sent it becomes a chat: the heading says what is happening,
 * the conversation fills the page, and the prompt bar sticks to the bottom of the screen. The conversation
 * is saved by the server after each reply and its id is put in the URL (/build?c=<id>), so it can be reopened.
 */
export function BuildPrompt({
  models: initialModels,
  signedIn,
  admitted,
  conversation,
  recent = [],
  templates,
}: {
  /** The models the picker offers, as the page was rendered; refreshed whenever the picker loads its quotas. */
  models: BuildModelOffer;
  signedIn: boolean;
  admitted: boolean;
  /** A saved conversation to continue (from /build?c=<id>). */
  conversation?: SavedConversation | null;
  recent?: RecentConversation[];
  /** Shown below everything else until the first message, at the page's full width. */
  templates?: ReactNode;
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
  // The model picked next to the prompt bar (else the server's default). Sent with every request of the turn,
  // including the ones sent by themselves after a tapped answer, so the transport reads it at send time.
  // A pick an admin has since switched off is forgotten without a word: the picker shows the default, and requests
  // carry no model, so the server builds on that same default.
  const stored = useStoredValue("local", MODEL_KEY);
  const [offer, setOffer] = useState(initialModels);
  const buildModel = modelFor(stored, offer);
  useEffect(() => {
    if (stored && !offer.models.some((id) => id === stored)) writeStored("local", MODEL_KEY, null);
  }, [stored, offer]);
  const { messages, sendMessage, addToolOutput, status, error } = useChat<BuildChatMessage>({
    id: chatId,
    messages: chatId === conversation?.id ? conversation.messages : undefined,
    transport: new DefaultChatTransport({ api: "/api/build", body: () => ({ model: storedModel() ?? undefined }) }),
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
    if (!chatting) window.history.replaceState(null, "", `/build?c=${chatId}`);
    // The sidebar lists it (or moves it to the top) at once, without reloading the page under the chat.
    announceConversation(chatId, chatting ? undefined : conversationTitle(prompt));
    stick.current = true;
    void sendMessage({ text: prompt });
    setText("");
    setTableOpen(false);
    writeStored("session", DRAFT_KEY, null);
  }

  function newChat() {
    window.history.replaceState(null, "", "/build");
    setChatId(crypto.randomUUID());
    setText("");
    input.current?.focus();
  }

  // While chatting the prompt bar is pinned to the bottom of the screen: the phone tab bar steps aside (globals.css).
  useEffect(() => {
    if (!chatting) return;
    document.body.dataset.chatting = "";
    return () => {
      delete document.body.dataset.chatting;
    };
  }, [chatting]);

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
        <div className={cx("min-w-0 flex-1", chatting && "pl-1")}>
          {/* Refreshes the quota (and the offered models) after each turn: the turn has just spent tokens. Hidden when
              no model is offered: the server builds on its env default. */}
          {buildModel && (
            <ModelPicker
              models={offer.models}
              value={buildModel}
              onChange={(id) => writeStored("local", MODEL_KEY, id)}
              onOffer={setOffer}
              refreshKey={status === "ready" ? messages.length : -1}
            />
          )}
        </div>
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
    <>
      {/* While chatting it fills the screen below the shell: on a phone the slim header (3.5rem) and <main>'s top padding
          (2rem); from sm up there is no header (the sidebar is beside it), only the padding. -mb-32 takes back <main>'s
          bottom padding, which is there for the tab bar that steps aside during a chat. */}
      <div className={cx("mx-auto w-full max-w-[760px] text-left", chatting && "-mb-32 flex min-h-[calc(100dvh-5.5rem)] flex-col sm:min-h-[calc(100dvh-2rem)]")}>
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
                    <Link key={c.id} href={`/build?c=${c.id}`} className="flex items-baseline justify-between gap-4 rounded-[var(--radius-md)] px-2 py-2.5 transition hover:bg-surface">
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
            <GoogleButton callbackURL="/build" />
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
      {!chatting && templates ? <div className="pt-16 sm:pt-24">{templates}</div> : null}
    </>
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
