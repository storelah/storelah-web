"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, ArrowUp02Icon, Cancel01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { AppReady, BuildChat, BuilderTurn, Thinking } from "@/components/BuildChat";
import { glyphOf } from "@/components/templates/StarterCard";
import { TemplatePickGrid, type PickItem } from "@/components/templates/TemplatePickGrid";
import { ModelPicker } from "@/components/ModelPicker";
import type { BuildModelId, BuildModelOffer } from "@/lib/ai/models";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PrereleaseCard } from "@/components/auth/PrereleaseCard";
import ParticleText from "@/components/reactbits/ParticleText";
import { Button, cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import { announceConversation, conversationTitle } from "@/lib/conversation-events";
import type { BuildChatMessage } from "@/lib/ai/build-chat";
import { formatDateTime } from "@/lib/format";

/** Textarea grows from MIN_HEIGHT (two lines) to MAX_HEIGHT, then scrolls. */
const MIN_HEIGHT = 76;
const MAX_HEIGHT = 268;

/** Where a prompt waits while the user is away signing in with Google. */
const DRAFT_KEY = "storelah:draft";
/** The model last picked in the prompt bar, remembered in this browser. */
const MODEL_KEY = "storelah:build-model";

/** The template picked in this tab, read by the chat transport when it sends. */
const TEMPLATE_KEY = "storelah:build-template";

function storedModel(): string | null {
  try {
    return window.localStorage.getItem(MODEL_KEY);
  } catch {
    return null;
  }
}

function storedTemplate(): string | null {
  try {
    return window.sessionStorage.getItem(TEMPLATE_KEY);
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
/** A template the prompt bar can start from: a starter or a specific one. */
export type TemplateChoice = { slug: string; name: string; icon: string | null };

/** Using a template as it is ("Use template"): the adopt request, then into the new app. */
type Adoption =
  | { state: "working"; template: TemplateChoice }
  | { state: "done"; template: TemplateChoice; app: { slug: string; name: string } }
  | { state: "error"; template: TemplateChoice; error: string };

/**
 * The Build page. Templates come first: until one is picked (a card in the grid under the prompt bar, the same cards
 * as /templates) the bar is inactive. The pick shows as a chip inside the bar; clicking the bar offers two ways on:
 *  - "Use template": the template is used as it is (the same request as "Use template" on its page), the page shows
 *    the app being made, then goes straight into it.
 *  - "Customise": the text box opens. Sending words starts a conversation with the builder that starts from the template (src/lib/ai/build-chat.ts). The
 *    heading says what is happening, the conversation fills the page, and the bar sticks to the bottom of the screen.
 *    It is saved by the server after each reply, with its template, and its id is put in the URL (/build?c=<id>).
 * `initialTemplate` is the pick the page opens with (/build?template=<slug>, from a template's "Use as base"), or the
 * base of the reopened conversation.
 */
export function BuildPrompt({
  models: initialModels,
  signedIn,
  admitted,
  conversation,
  recent = [],
  templates = [],
  initialTemplate = null,
}: {
  /** The models the picker offers, as the page was rendered; refreshed whenever the picker loads its quotas. */
  models: BuildModelOffer;
  signedIn: boolean;
  admitted: boolean;
  /** A saved conversation to continue (from /build?c=<id>). */
  conversation?: SavedConversation | null;
  recent?: RecentConversation[];
  /** Storelah's templates, starters first, as choices below the prompt bar until the first message, at the page's full width. */
  templates?: PickItem[];
  initialTemplate?: TemplateChoice | null;
}) {
  const router = useRouter();
  const input = useRef<HTMLTextAreaElement>(null);
  const formEl = useRef<HTMLFormElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const [gate, setGate] = useState<"login" | "code" | null>(null);
  // Signed in but not admitted: the code card opens by itself until dismissed.
  const [codeDismissed, setCodeDismissed] = useState(false);
  const codeOpen = gate === "code" || (signedIn && !admitted && !codeDismissed);
  // Back from Google the prompt is restored from the draft (not sent) until the user edits it.
  const draft = useStoredValue("session", DRAFT_KEY);
  const [typed, setText] = useState<string | null>(null);
  const text = typed ?? draft ?? "";
  // The template the app starts from. Sent with every request of the conversation (the server keeps the first one).
  const [picked, setPicked] = useState<TemplateChoice | null>(initialTemplate);
  // The transport reads the pick when it sends (also the requests sent by themselves after a tapped answer), from this tab's storage.
  useEffect(() => writeStored("session", TEMPLATE_KEY, picked?.slug ?? null), [picked]);
  const [adoption, setAdoption] = useState<Adoption | null>(null);
  // With a template picked, the bar first offers two ways on: "Use template" (made at once, then straight into the app)
  // or "Customise" (the text box, to say how they will use it). Clicking the bar shows the choice. Arriving from a
  // template's "Customise template" (an initial pick) goes straight to the text box, as does a restored draft.
  const [mode, setMode] = useState<"idle" | "choose" | "customise">(initialTemplate ? "customise" : "idle");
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
    transport: new DefaultChatTransport({
      api: "/api/build",
      body: () => ({ model: storedModel() ?? undefined, template: storedTemplate() ?? undefined }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const busy = status === "submitted" || status === "streaming";
  // How many messages there were when the person sent: until the AI SDK has added theirs and set off (a tick later),
  // the send is pending, so the chat and its "Thinking" line are on screen from the very moment of sending.
  const [sentAt, setSentAt] = useState<number | null>(null);
  const pending = sentAt !== null && status === "ready" && messages.length <= sentAt;
  const chatting = messages.length > 0 || pending;
  const active = chatting || adoption !== null;
  const built =
    adoption?.state === "done" || messages.some((m) => m.parts.some((p) => p.type === "tool-build_app" && p.state === "output-available"));
  const heading = !active ? "What's your new app like?" : built ? "Your new app is ready" : "Creating your new app";

  // Before the first message a template must be picked, and then sending works with or without words; in the
  // conversation a reply needs at least a word.
  const customising = mode === "customise" || text.length > 0;
  const canSend = chatting ? text.trim().length > 0 && !busy : !!picked && adoption === null && customising && text.trim().length > 0;

  function pick(t: TemplateChoice) {
    const next = picked?.slug === t.slug ? null : t;
    setPicked(next);
    window.history.replaceState(null, "", next ? `/build?template=${encodeURIComponent(next.slug)}` : "/build");
    if (!next) return;
    formEl.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    // A phone would raise its keyboard over the cards; a computer gets the cursor in the bar.
    if (window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }

  function unpick() {
    setPicked(null);
    setMode("idle");
    window.history.replaceState(null, "", "/build");
  }

  /** "Use template": the same request as "Use template" on its page; once made, straight into the new app. */
  async function adoptAsIs(template: TemplateChoice) {
    // Gate first, as for sending: Google sign-in, then the pre-release code. The pick stays put.
    if (!signedIn) return setGate("login");
    if (!admitted) return setGate("code");
    setAdoption({ state: "working", template });
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(template.slug)}/adopt`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as { error?: string; slug?: string; name?: string };
      if (!res.ok || !json.slug) throw new Error(json.error ?? "Could not make the app. Try again.");
      setAdoption({ state: "done", template, app: { slug: json.slug, name: json.name ?? template.name } });
      router.push(`/apps/${json.slug}`);
    } catch (e) {
      setAdoption({ state: "error", template, error: (e as Error).message });
    }
  }

  async function build(e?: FormEvent) {
    e?.preventDefault();
    if (!canSend) return;
    // Gate: Google sign-in, then the pre-release code. The prompt and the pick stay put throughout.
    if (!signedIn) {
      writeStored("session", DRAFT_KEY, text || null);
      setGate("login");
      return;
    }
    if (!admitted) {
      setGate("code");
      return;
    }
    const words = text.trim();
    if (!words) return;
    if (!chatting) window.history.replaceState(null, "", `/build?c=${chatId}`);
    // The sidebar lists it (or moves it to the top) at once, without reloading the page under the chat.
    announceConversation(chatId, chatting ? undefined : conversationTitle(words));
    stick.current = true;
    setSentAt(messages.length);
    void sendMessage({ text: words });
    setText("");
    writeStored("session", DRAFT_KEY, null);
  }

  function newChat() {
    window.history.replaceState(null, "", "/build");
    setChatId(crypto.randomUUID());
    setSentAt(null);
    setAdoption(null);
    setPicked(null);
    setMode("idle");
    setText("");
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

  // Inactive until a template is picked: nothing can be typed, and the bar says why.
  const locked = !chatting && !picked;
  const placeholder = chatting ? "Reply, or ask for another view…" : picked ? "How will you use it?" : "Pick a template to start";
  // A picked template, before the person has chosen how to go on: the bar offers the two ways instead of the text box.
  const choosing = !chatting && !!picked && !customising;

  const form = (
    <form
      ref={formEl}
      onSubmit={build}
      className={cx(
        "scroll-my-6 rounded-[var(--radius-xl)] border transition",
        locked ? "border-transparent bg-surface" : "border-line bg-bg focus-within:border-line-strong",
      )}
    >
      {picked && (
        <div className="flex px-4 pt-4">
          <span className="flex min-w-0 max-w-full items-center gap-2 rounded-[var(--radius-pill)] bg-surface py-1 pl-3 pr-1 text-sm text-ink">
            <HugeiconsIcon icon={glyphOf(picked)} size={16} strokeWidth={1.8} className="shrink-0 text-data" />
            <span className="min-w-0 truncate">{picked.name}</span>
            {chatting ? (
              <span className="pr-2" />
            ) : (
              <button
                type="button"
                onClick={unpick}
                disabled={adoption !== null}
                aria-label={`Remove the template ${picked.name}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink disabled:opacity-40"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
              </button>
            )}
          </span>
        </div>
      )}
      {choosing && (
        <div className="px-4 pb-1 pt-3">
          {mode === "choose" ? (
            <div className="flex flex-wrap items-center gap-2 px-2 py-1">
              <Button type="button" onClick={() => picked && void adoptAsIs(picked)}>
                Use template
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setMode("customise");
                  requestAnimationFrame(() => input.current?.focus());
                }}
              >
                Customise
              </Button>
            </div>
          ) : (
            <button type="button" onClick={() => setMode("choose")} className="block w-full px-2 py-1 text-left text-base leading-6 text-ink-3">
              Use it as it is, or customise it
            </button>
          )}
        </div>
      )}
      <div className={cx("relative", choosing && "hidden")}>
        <div
          ref={mirror}
          aria-hidden
          className={cx("pointer-events-none invisible absolute inset-x-0 top-0 whitespace-pre-wrap break-words px-6 pb-2 text-base leading-6", picked ? "pt-3" : "pt-5")}
        >
          {text + "\u200b"}
        </div>
        <textarea
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          disabled={locked || adoption !== null}
          placeholder={placeholder}
          aria-label={chatting ? "Reply to the builder" : "How you'll use the template"}
          style={{ height }}
          className={cx(
            "block w-full resize-none bg-transparent px-6 pb-2 text-base leading-6 text-ink outline-none transition-[height] duration-300 ease-out placeholder:text-ink-3 disabled:cursor-not-allowed",
            picked ? "pt-3" : "pt-5",
            height >= MAX_HEIGHT ? "overflow-y-auto" : "overflow-hidden",
          )}
        />
      </div>
      <div className="flex items-center gap-3 px-3 pb-3">
        <div className="min-w-0 flex-1 pl-1">
          {/* Refreshes the quota (and the offered models) after each turn: the turn has just spent tokens. Hidden when
              no model is offered: the server builds on its env default. */}
          {buildModel && (
            <ModelPicker
              models={offer.models}
              value={buildModel}
              onChange={(id) => writeStored("local", MODEL_KEY, id)}
              onOffer={setOffer}
              refreshKey={status === "ready" ? messages.length : -1}
              live={admitted}
            />
          )}
        </div>
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-data text-data-ink transition hover:opacity-90 active:scale-95 disabled:bg-surface-2 disabled:text-ink-3 disabled:hover:opacity-100"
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
        <div className={cx("relative text-center", active ? "pb-1" : "pb-6")}>
          <div role="heading" aria-level={1}>
            <ParticleText
              text={heading}
              fontSize={active ? "clamp(1.5rem, 4vw, 2rem)" : "clamp(2.25rem, 5.5vw, 3.25rem)"}
              fontWeight={400}
              color="#0a0a0a"
              highlightColor="#8b8b94"
              glow={false}
              particleSize={active ? 1.6 : 2.2}
              density={2}
              scatter={120}
              pointerRepel={24}
              repelRadius={80}
              // Important: the component's own h-full would otherwise win on phones and draw a 0px canvas.
              className={active ? "h-12! min-h-0! sm:h-14!" : "h-20! min-h-0! sm:h-24!"}
            />
          </div>
          {active && (
            <button
              type="button"
              onClick={newChat}
              disabled={busy || adoption?.state === "working"}
              className="absolute right-0 top-1/2 flex -translate-y-1/2 items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-2 text-sm text-ink-2 transition hover:bg-surface hover:text-ink disabled:opacity-40 max-sm:static max-sm:mx-auto max-sm:translate-y-0"
            >
              <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.8} />
              {adoption ? "New app" : "New chat"}
            </button>
          )}
        </div>

        {adoption ? (
          <div className="py-4">
            <BuilderTurn>
              {adoption.state === "working" && <Thinking label="Building your app" steps={[`Making your app from ${adoption.template.name}`]} />}
              {adoption.state === "error" && (
                <>
                  <Thinking label="Could not build the app" steps={[`Making your app from ${adoption.template.name}`]} working={false} />
                  <p className="text-sm text-bad">{adoption.error}</p>
                </>
              )}
              {adoption.state === "done" && (
                <>
                  <Thinking label="Building your app" doneLabel={`Built ${adoption.app.name}`} steps={[`Made from ${adoption.template.name}`]} working={false} />
                  <AppReady name={adoption.app.name} slug={adoption.app.slug} note={`Made from ${adoption.template.name}, ready for your first entry`} />
                </>
              )}
            </BuilderTurn>
          </div>
        ) : chatting ? (
          <>
            <div className="flex-1">
              <BuildChat messages={messages} addToolOutput={addToolOutput} busy={busy} pending={pending} error={error?.message} />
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
              <p className="text-sm text-ink-2">Your template and words stay here while you sign in.</p>
            </div>
            <GoogleButton callbackURL={picked ? `/build?template=${encodeURIComponent(picked.slug)}` : "/build"} />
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
      {!active && templates.length > 0 ? (
        <section aria-labelledby="pick-heading" className="space-y-6 pt-12 sm:pt-16">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 id="pick-heading" className="text-xl font-normal tracking-tight text-ink sm:text-2xl">
              Pick a template
            </h2>
            <Link
              href="/templates"
              className="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-pill)] text-sm text-ink-2 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
            >
              Browse all templates
              <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
            </Link>
          </div>
          <TemplatePickGrid items={templates} selected={picked?.slug ?? null} onSelect={(i) => pick({ slug: i.slug, name: i.name, icon: i.icon })} />
        </section>
      ) : null}
    </>
  );
}
