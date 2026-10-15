"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, ArrowUp02Icon, Cancel01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { templatePreview } from "@/app/(app)/build/actions";
import { AppTile } from "@/components/AppIcon";
import { AppReady, BuildChat, BuilderTurn, Thinking } from "@/components/BuildChat";
import { glyphOf } from "@/components/templates/StarterCard";
import { TemplatePickGrid, type PickItem } from "@/components/templates/TemplatePickGrid";
import { TemplatePreviewSheet, type SheetContent } from "@/components/templates/TemplatePreviewSheet";
import { ModelPicker, useBuildModels } from "@/components/ModelPicker";
import type { BuildModelId, BuildModelOffer, ModelQuota } from "@/lib/ai/models";
import ParticleText from "@/components/reactbits/ParticleText";
import { Button, ButtonLink, cx } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";
import { useStoredValue, writeStored } from "@/lib/browser-storage";
import { announceConversation, conversationTitle } from "@/lib/conversation-events";
import type { BuildChatMessage } from "@/lib/ai/build-chat";
import { MAX_CHAT_MESSAGE_CHARS } from "@/lib/ai/prompt-limits";

/** Textarea grows from MIN_HEIGHT (two lines) to MAX_HEIGHT, then scrolls. */
const MIN_HEIGHT = 76;
const MAX_HEIGHT = 268;

/** The model last picked in the prompt bar, remembered in this browser. */
const MODEL_KEY = "storelah:build-model";

/** The template picked in this tab, read by the chat transport when it sends. */
const TEMPLATE_KEY = "storelah:build-template";

/** The URL's name for the template being previewed in the sheet (/build?preview=<slug>). */
const PREVIEW_PARAM = "preview";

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

/** This page's URL with the preview param set to `slug`, or dropped for null; the rest of the query kept. */
function withPreview(slug: string | null) {
  const url = new URL(window.location.href);
  if (slug) url.searchParams.set(PREVIEW_PARAM, slug);
  else url.searchParams.delete(PREVIEW_PARAM);
  return url.pathname + url.search;
}

const templateUrl = (t: TemplateChoice | null) => (t ? `/build?template=${encodeURIComponent(t.slug)}` : "/build");

export type SavedConversation = { id: string; messages: BuildChatMessage[] };
/** A template the prompt bar can start from: a starter or a specific one. */
export type TemplateChoice = { slug: string; name: string; icon: string | null };

/** Using a template as it is ("Create app"): the adopt request, then into the new app. */
type Adoption =
  | { state: "working"; template: TemplateChoice }
  | { state: "done"; template: TemplateChoice; app: { slug: string; name: string } }
  | { state: "error"; template: TemplateChoice; error: string };

/**
 * The Build page. Templates come first: until one is picked the prompt bar is inactive. A card in the grid under it
 * (the same cards as /templates) opens the template's preview in a sheet over the page (TemplatePreviewSheet, the same
 * overview as its own page; the URL says /build?preview=<slug>, so back and forward open and close it), with "Use
 * this template" and "Customise". Picked, the bar gives way to the template (its icon and name, Preview, ✕ to un-pick
 * and start over) and two buttons on the left:
 *  - "Create app": the template is used as it is (the same request as "Use template" on its page), the page shows
 *    the app being made, then goes straight into it.
 *  - "Customise": the prompt bar comes back with the template as a chip, the text box and the model picker. Sending
 *    words starts a conversation with the builder that starts from the template (src/lib/ai/build-chat.ts). The
 *    heading says what is happening, the conversation fills the page, and the bar sticks to the bottom of the screen.
 *    It is saved by the server after each reply, with its template, and its id is put in the URL (/build?c=<id>).
 * `initialTemplate` is the pick the page opens with (/build?template=<slug>, from a template's "Customise template"), or
 * the base of the reopened conversation. Only members reach this page (the (app) layout's gate).
 */
export function BuildPrompt({
  models: initialModels,
  quotas,
  conversation,
  templates = [],
  initialTemplate = null,
}: {
  /** The models the picker offers, as the page was rendered; refreshed whenever the quotas reload (useBuildModels). */
  models: BuildModelOffer;
  /** Each offered model's free quota left, as the page was rendered. */
  quotas: ModelQuota[];
  /** A saved conversation to continue (from /build?c=<id>). */
  conversation?: SavedConversation | null;
  /** Storelah's templates, starters first, as choices below the prompt bar until the first message, at the page's full width. */
  templates?: PickItem[];
  initialTemplate?: TemplateChoice | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const input = useRef<HTMLTextAreaElement>(null);
  const formEl = useRef<HTMLFormElement>(null);
  const pickedEl = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const [text, setText] = useState("");
  // The template the app starts from. Sent with every request of the conversation (the server keeps the first one).
  const [picked, setPicked] = useState<TemplateChoice | null>(initialTemplate);
  // The transport reads the pick when it sends (also the requests sent by themselves after a tapped answer), from this tab's storage.
  useEffect(() => writeStored("session", TEMPLATE_KEY, picked?.slug ?? null), [picked]);
  const [adoption, setAdoption] = useState<Adoption | null>(null);
  // With a template picked, the person first chooses how to go on: "Create app" (made at once, then straight into it)
  // or "Customise" (the prompt bar opens for how they will use it).
  const [mode, setMode] = useState<"choose" | "customise">("choose");
  // The conversation with the builder (src/lib/ai/build-chat.ts). A tapped answer to a question is sent on by itself.
  // Its id is made here so the URL can name it from the first message; the server saves it under that id.
  const [chatId, setChatId] = useState(() => conversation?.id ?? crypto.randomUUID());
  // The model picked next to the prompt bar (else the server's default). Sent with every request of the turn,
  // including the ones sent by themselves after a tapped answer, so the transport reads it at send time.
  // A pick an admin has since switched off is forgotten without a word: the picker shows the default, and requests
  // carry no model, so the server builds on that same default.
  const stored = useStoredValue("local", MODEL_KEY);
  const [turns, setTurns] = useState(0);
  const { messages, sendMessage, addToolOutput, status, error } = useChat<BuildChatMessage>({
    id: chatId,
    messages: chatId === conversation?.id ? conversation.messages : undefined,
    transport: new DefaultChatTransport({
      api: "/api/build",
      body: () => ({ model: storedModel() ?? undefined, template: storedTemplate() ?? undefined }),
      // Only the newest message goes up: the server keeps the history (src/lib/ai/build-history.ts).
      prepareSendMessagesRequest: ({ id, messages, body }) => ({ body: { ...body, id, message: messages.at(-1) } }),
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    // Each finished response spent tokens (one that failed too: it may have used up the model's quota), so the picker's
    // quota refreshes on this count. Not the message count: an answered question continues the same assistant message.
    onFinish: () => setTurns((n) => n + 1),
  });
  const busy = status === "submitted" || status === "streaming";
  // The offered models and their quotas: the page's, reloaded once each response has finished, failed ones included.
  const { offer, quotas: quotaOf, reload } = useBuildModels({ models: initialModels, quotas, live: true, refreshKey: busy ? null : turns });
  const buildModel = modelFor(stored, offer);
  useEffect(() => {
    if (stored && !offer.models.some((id) => id === stored)) writeStored("local", MODEL_KEY, null);
  }, [stored, offer]);
  // How many messages there were when the person sent: until the AI SDK has added theirs and set off (a tick later),
  // the send is pending, so the chat and its "Thinking" line are on screen from the very moment of sending.
  const [sentAt, setSentAt] = useState<number | null>(null);
  const pending = sentAt !== null && status === "ready" && messages.length <= sentAt;
  const chatting = messages.length > 0 || pending;
  const active = chatting || adoption !== null;
  const built =
    adoption?.state === "done" || messages.some((m) => m.parts.some((p) => p.type === "tool-build_app" && p.state === "output-available"));
  const heading = !active ? "What's your new app like?" : built ? "Your new app is ready" : "Creating your new app";

  // Before the first message a template must be picked and words typed; in the conversation a reply needs a word.
  const canSend = chatting ? text.trim().length > 0 && !busy : !!picked && adoption === null && text.trim().length > 0;

  // The template previewed in the sheet: named by the URL (/build?preview=<slug>), only before the app is under way.
  const previewing = !active ? params.get(PREVIEW_PARAM) : null;
  // True while the open preview is the history entry this page pushed, so closing it is a step back.
  const pushedPreview = useRef(false);
  // Each previewed template, drawn on the server (templatePreview), kept for the visit: undefined while it loads. A
  // failed load is kept as "error" (not retried by itself, so a lasting failure does not loop) until "Try again".
  const [previews, setPreviews] = useState<Record<string, SheetContent>>({});
  // Run once the sheet has closed, in place of Vaul returning focus to the card that opened it.
  const afterSheet = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!previewing) {
      pushedPreview.current = false;
      return;
    }
    if (previewing in previews) return;
    let live = true;
    templatePreview(previewing).then(
      (r) => live && setPreviews((p) => ({ ...p, [previewing]: r })),
      () => live && setPreviews((p) => ({ ...p, [previewing]: "error" })),
    );
    return () => {
      live = false;
    };
  }, [previewing, previews]);

  function openPreview(slug: string) {
    // A history entry of its own (Next keeps useSearchParams in step), so the back button closes the sheet.
    window.history.pushState(null, "", withPreview(slug));
    pushedPreview.current = true;
  }

  function closePreview() {
    if (pushedPreview.current) {
      pushedPreview.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", withPreview(null));
    }
  }

  /**
   * Picks `t` from the sheet or the bar; the URL names the pick (/build?template=<slug>). A preview this page pushed is
   * stepped back over first, so its entry does not linger behind the pick and Back leaves Build as it did before.
   */
  function choose(t: TemplateChoice, next: "choose" | "customise") {
    setPicked(t);
    setMode(next);
    if (pushedPreview.current) {
      pushedPreview.current = false;
      window.addEventListener("popstate", () => window.history.replaceState(null, "", templateUrl(t)), { once: true });
      window.history.back();
    } else {
      window.history.replaceState(null, "", templateUrl(t));
    }
    if (next === "customise") {
      // The bar mounts with this render; a computer gets the cursor in it, a phone its keyboard (they asked to type).
      afterSheet.current = () => input.current?.focus({ preventScroll: true });
      requestAnimationFrame(() => formEl.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } else {
      afterSheet.current = () => pickedEl.current?.querySelector<HTMLButtonElement>("[data-create]")?.focus({ preventScroll: true });
      requestAnimationFrame(() => pickedEl.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
    // Chosen on the page itself (no sheet open), focus moves now.
    if (!previewing) {
      const focus = afterSheet.current;
      afterSheet.current = null;
      requestAnimationFrame(() => focus?.());
    }
  }

  function unpick() {
    setPicked(null);
    setMode("choose");
    setText("");
    window.history.replaceState(null, "", "/build");
  }

  /** "Create app": the same request as "Use template" on its page; once made, straight into the new app. */
  async function adoptAsIs(template: TemplateChoice) {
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
    const words = text.trim();
    if (!words) return;
    if (!chatting) window.history.replaceState(null, "", `/build?c=${chatId}`);
    // Announced for a list of conversations beside the chat (conversation-events); /chats loads its own on each visit.
    announceConversation(chatId, chatting ? undefined : conversationTitle(words));
    stick.current = true;
    setSentAt(messages.length);
    void sendMessage({ text: words });
    setText("");
  }

  function newChat() {
    window.history.replaceState(null, "", "/build");
    setChatId(crypto.randomUUID());
    setSentAt(null);
    setAdoption(null);
    setPicked(null);
    setMode("choose");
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

  // A picked template, before the person has chosen how to go on: the two buttons stand in for the prompt bar.
  const choosing = !chatting && !!picked && mode === "choose";

  // A hidden copy of the text measures how tall the textarea should be, so its height can animate. The bar (and so
  // the copy) is not on the page while choosing, so this runs again when it comes back.
  useEffect(() => {
    const el = mirror.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, el.offsetHeight))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [choosing]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void build();
    }
  }

  // Inactive until a template is picked: nothing can be typed, and the bar says why.
  const locked = !chatting && !picked;
  const placeholder = chatting ? "Reply, or ask for another view…" : picked ? "How will you use it?" : "Pick a template to start";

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
      <div className="relative">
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
          maxLength={MAX_CHAT_MESSAGE_CHARS}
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
          {/* Hidden when no model is offered: the server builds on its env default. */}
          {buildModel && (
            <ModelPicker models={offer.models} quotas={quotaOf} value={buildModel} onChange={(id) => writeStored("local", MODEL_KEY, id)} onOpen={reload} />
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

  /** The picked template and the two ways on, on the left: no text box or model picker until "Customise". */
  const chosen = picked && (
    <div ref={pickedEl} className="scroll-my-6 space-y-5">
      <div className="flex items-center gap-3">
        <AppTile icon={appIconOf(picked).icon} className="w-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-3">Template</p>
          <p className="truncate text-lg tracking-tight text-ink">{picked.name}</p>
        </div>
        <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => openPreview(picked.slug)}>
          Preview
        </Button>
        <button
          type="button"
          onClick={unpick}
          aria-label={`Remove the template ${picked.name}`}
          title="Remove the template"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 transition outline-none hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" data-create onClick={() => void adoptAsIs(picked)}>
          Create app
        </Button>
        <Button size="lg" variant="secondary" onClick={() => choose(picked, "customise")}>
          Customise
        </Button>
      </div>
    </div>
  );

  // The sheet's name while its overview loads: from the grid's card, or the pick.
  const previewName = previewing ? (templates.find((t) => t.slug === previewing)?.name ?? (picked?.slug === previewing ? picked.name : undefined)) : undefined;

  return (
    <>
      {/* While chatting it fills the screen below the header (3.5rem on a phone, 4rem from sm up) and <main>'s top
          padding (2rem). -mb-32 takes back <main>'s bottom padding, which is there for the tab bar that steps aside
          during a chat. */}
      <div className={cx("mx-auto w-full max-w-[760px] text-left", chatting && "-mb-32 flex min-h-[calc(100dvh-5.5rem)] flex-col sm:min-h-[calc(100dvh-6rem)]")}>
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
              <BuildChat messages={messages} addToolOutput={addToolOutput} busy={busy} pending={pending} error={error ? chatError(error) : undefined} />
            </div>
            {/* The bar stays at the bottom of the screen while the conversation scrolls behind it. */}
            <div className="sticky bottom-0 z-20 -mx-4 bg-gradient-to-t from-bg from-75% to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8 sm:-mx-6 sm:px-6">
              {form}
            </div>
            {/* Scrolled to as the conversation grows: below the bar, so the newest reply is never hidden behind it. */}
            <div ref={end} />
          </>
        ) : choosing ? (
          chosen
        ) : (
          form
        )}
      </div>
      {!active && templates.length > 0 ? (
        <section aria-labelledby="pick-heading" className="space-y-6 pt-12 sm:pt-16">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <h2 id="pick-heading" className="text-xl font-normal tracking-tight text-ink sm:text-2xl">
              Pick a template
            </h2>
            {/* The way to the whole gallery (Templates is not in the navigation): a clear button, not a quiet link. */}
            <ButtonLink href="/templates" variant="secondary" size="sm" className="shrink-0 gap-1">
              Browse all templates
              <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
            </ButtonLink>
          </div>
          <TemplatePickGrid items={templates} selected={picked?.slug ?? null} onOpen={(i) => openPreview(i.slug)} />
        </section>
      ) : null}
      <TemplatePreviewSheet
        open={!!previewing}
        name={previewName}
        content={previewing ? previews[previewing] : undefined}
        onClose={closePreview}
        onUse={(t) => choose(t, "choose")}
        onCustomise={(t) => choose(t, "customise")}
        onRetry={() =>
          setPreviews((p) => {
            const rest = { ...p };
            if (previewing) delete rest[previewing];
            return rest;
          })
        }
        onCloseAutoFocus={(e) => {
          const next = afterSheet.current;
          if (!next) return;
          afterSheet.current = null;
          e.preventDefault();
          next();
        }}
      />
    </>
  );
}

/**
 * The chat's error in words. A refused request (400, 409, 429 past the limits) reaches useChat as an error whose
 * message is the raw response body, {"error": "..."}: its `error` is the sentence to show.
 */
function chatError(error: Error): string {
  try {
    const body = JSON.parse(error.message) as { error?: unknown } | null;
    if (typeof body?.error === "string" && body.error) return body.error;
  } catch {
    // Not JSON: an error from the stream itself, already in words.
  }
  return error.message || "Something went wrong. Try again.";
}
