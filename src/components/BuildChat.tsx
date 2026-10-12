"use client";

/**
 * The conversation under the Build page's prompt bar. Each message part is drawn by a component of ours:
 *  - text                 what the builder or the person said
 *  - tool-show_structure  the proposed tables as a plain, read-only table (StructurePreview); nothing is built yet
 *  - tool-ask_preference  a question with tappable options; the tap is the tool's output
 *  - tool-build_app       the build's real stages (data-progress parts), then the new app with "Open app" (AppReady)
 *  - tool-design_view     the designed view with example data and "Add to Overview"
 * This is AI SDK generative UI: the model picks tools and fills their inputs; we own every pixel.
 */
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import type { ChatAddToolOutputFunction } from "ai";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { StructurePreview } from "@/components/StructurePreview";
import { ViewPreview } from "@/components/ViewPreview";
import { ButtonLink, cx } from "@/components/ui";
import type { BuildChatMessage, ProgressData } from "@/lib/ai/build-chat";
import { newAppCard } from "@/app/(app)/build/actions";

type AddToolOutput = ChatAddToolOutputFunction<BuildChatMessage>;
type Part = BuildChatMessage["parts"][number];

function progressOf(message: BuildChatMessage, toolCallId: string): ProgressData | undefined {
  const part = message.parts.find((p) => p.type === "data-progress" && p.id === toolCallId);
  return part?.type === "data-progress" ? part.data : undefined;
}

export function Thinking({ label, steps, working = true, doneLabel }: { label: string; steps: string[]; working?: boolean; doneLabel?: string }) {
  return (
    <div className="text-sm text-ink-2">
      <ThoughtLine working={working} label={label} doneLabel={doneLabel ?? label} steps={steps} showTimer={working} color="#52525b" glyph="sparkle" />
    </div>
  );
}

/** The builder's words: plain text on the page, no bubble. */
function Said({ children }: { children: ReactNode }) {
  return <p className="whitespace-pre-wrap text-[15px] leading-7 text-ink">{children}</p>;
}

/**
 * The finished app, the end of a build (from the chat, or a template used as it is), drawn like a template card: a
 * picture of its Overview, its icon, name and what it stores, and "Open app", the only link into it (NewAppCard,
 * rendered on the server by newAppCard). A soft placeholder holds its place while it loads; if it cannot be drawn,
 * the plain card below stands in.
 */
export function AppReady({ name, slug, tables = [], note }: { name: string; slug: string; tables?: { label: string; fields: string[] }[]; note?: string }) {
  // undefined: loading; null: not available, so the plain card; "missing": the app no longer exists.
  const [card, setCard] = useState<ReactNode | null | undefined | "missing">(undefined);
  useEffect(() => {
    let live = true;
    newAppCard(slug).then(
      (r) => live && setCard(r === null ? null : "missing" in r ? "missing" : r.card),
      () => live && setCard(null),
    );
    return () => {
      live = false;
    };
  }, [slug]);
  if (card === "missing") {
    return (
      <div className="max-w-md rounded-[var(--radius-lg)] bg-surface px-5 py-4">
        <p className="text-sm text-ink">{name}</p>
        <p className="text-xs leading-5 text-ink-3">This app was deleted.</p>
      </div>
    );
  }
  if (card) return card;
  if (card === undefined) {
    return (
      <div aria-busy className="max-w-md space-y-3">
        <div className="aspect-[16/10] animate-pulse rounded-[var(--radius-lg)] bg-surface" />
        <div className="flex items-center gap-3 px-0.5">
          <div className="h-9 w-9 animate-pulse rounded-[10px] bg-surface" />
          <div className="flex-1 space-y-1.5">
            <p className="text-sm text-ink">{name}</p>
            <div className="h-3 w-40 animate-pulse rounded-full bg-surface" />
          </div>
        </div>
      </div>
    );
  }
  return <PlainAppReady name={name} slug={slug} tables={tables} note={note} />;
}

/** The plain finished-app card: name, tables in one line, "Open app". The fallback when the preview cannot be drawn. */
function PlainAppReady({ name, slug, tables = [], note }: { name: string; slug: string; tables?: { label: string; fields: string[] }[]; note?: string }) {
  const line = note ?? tables.map((t) => `${t.label}: ${t.fields.join(", ")}`).join(" · ");
  return (
    <div className="flex max-w-xl flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-[var(--radius-lg)] bg-surface px-5 py-4">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm text-ink">{name}</p>
        {line && <p className="text-xs leading-5 text-ink-3">{line}</p>}
      </div>
      <ButtonLink href={`/apps/${slug}`} className="shrink-0">
        Open app
      </ButtonLink>
    </div>
  );
}

/** The builder's side of the conversation: its replies stacked, full width. */
export function BuilderTurn({ children }: { children: ReactNode }) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}

const OTHER = "__other__";

/**
 * A question as a card: options as rows to pick (one, or several when `multiple`), plus "Something else"
 * with a text box. Sending turns the choice into text, which becomes the tool's output. Once answered,
 * the card stays as a record of what was chosen.
 */
function QuestionCard({
  question,
  options,
  multiple,
  answer,
  open,
  onAnswer,
}: {
  question: string;
  options: string[];
  multiple: boolean;
  /** The answer already given, when the card is closed. */
  answer: string | null;
  open: boolean;
  onAnswer: (text: string) => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const otherOn = picked.includes(OTHER);
  const chosen = [...picked.filter((p) => p !== OTHER), ...(otherOn && other.trim() ? [other.trim()] : [])];
  const ready = chosen.length > 0 && (!otherOn || other.trim().length > 0);

  function toggle(value: string) {
    if (!open) return;
    setPicked((now) => (multiple ? (now.includes(value) ? now.filter((v) => v !== value) : [...now, value]) : [value]));
  }

  function send(e: FormEvent) {
    e.preventDefault();
    if (ready) onAnswer(chosen.join(", "));
  }

  // Closed: which options the answer contains, and any typed text that matches none of them.
  const given = answer ?? "";
  const isGiven = (o: string) => given.split(", ").includes(o);
  const typed = answer != null && !options.some(isGiven) ? answer : answer?.split(", ").filter((a) => !options.includes(a)).join(", ");

  const rows = [...options.map((o) => ({ value: o, label: o })), { value: OTHER, label: "Something else" }];
  return (
    <form onSubmit={send} className="surface max-w-xl space-y-4 p-5" aria-labelledby={`${id}-q`}>
      <div className="space-y-1">
        <p id={`${id}-q`} className="text-[15px] leading-6 text-ink">
          {question}
        </p>
        <p className="text-xs text-ink-3">{multiple ? "Choose any that apply" : "Choose one"}</p>
      </div>
      <div role={multiple ? "group" : "radiogroup"} aria-labelledby={`${id}-q`} className="space-y-1.5">
        {rows.map((r) => {
          const on = open ? picked.includes(r.value) : r.value === OTHER ? !!typed : isGiven(r.value);
          return (
            <button
              key={r.value}
              type="button"
              role={multiple ? "checkbox" : "radio"}
              aria-checked={on}
              disabled={!open}
              onClick={() => toggle(r.value)}
              className={cx(
                "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3.5 py-2.5 text-left text-sm transition",
                on ? "bg-surface-2 text-ink" : open ? "bg-surface text-ink hover:bg-surface-2" : "bg-surface text-ink-3",
              )}
            >
              <span
                aria-hidden
                className={cx(
                  "flex h-4.5 w-4.5 shrink-0 items-center justify-center border transition",
                  multiple ? "rounded-[5px]" : "rounded-full",
                  on ? "border-accent bg-accent text-accent-ink" : "border-line-strong bg-bg",
                )}
              >
                {on && (multiple ? <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.5} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />)}
              </span>
              <span className="min-w-0 flex-1">{r.value === OTHER && !open && typed ? `Something else: ${typed}` : r.label}</span>
            </button>
          );
        })}
        {open && otherOn && (
          <input
            autoFocus
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="Type your answer"
            aria-label="Your own answer"
            className="input"
          />
        )}
      </div>
      {open && (
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!ready}
            className="h-9 rounded-[var(--radius-pill)] bg-accent px-5 text-sm font-medium text-accent-ink transition hover:bg-accent-hover disabled:bg-surface-2 disabled:text-ink-3"
          >
            Continue
          </button>
        </div>
      )}
    </form>
  );
}

/**
 * `live`: this message is the one streaming right now. A tool step without its result is "working" only then; in a
 * reopened conversation (or after the stream broke off) it never will finish, so it shows as stopped, not spinning.
 */
function AssistantPart({ message, part, addToolOutput, last, live }: { message: BuildChatMessage; part: Part; addToolOutput: AddToolOutput; last: boolean; live: boolean }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <Said>{part.text}</Said> : null;

    case "tool-show_structure": {
      if (part.state === "input-streaming") return live ? <Thinking label="Drafting the tables" steps={[]} /> : null;
      // A proposal past the limits is refused before it is shown; the builder sends a smaller one.
      if (part.state === "output-error" || !part.input) return null;
      return <StructurePreview structure={part.input} />;
    }

    case "tool-ask_preference": {
      if (part.state === "input-streaming") return live ? <Thinking label="Thinking of a question" steps={[]} /> : null;
      // A question the model sent in the wrong shape is refused and asked again: nothing to answer here.
      if (!part.input || part.state === "output-error") return null;
      return (
        <QuestionCard
          question={part.input.question ?? ""}
          options={part.input.options ?? []}
          multiple={!!part.input.multiple}
          answer={part.state === "output-available" ? part.output : null}
          open={part.state === "input-available" && last}
          onAnswer={(text) => void addToolOutput({ tool: "ask_preference", toolCallId: part.toolCallId, output: text })}
        />
      );
    }

    case "tool-build_app": {
      const progress = progressOf(message, part.toolCallId);
      const steps = progress?.steps.length ? progress.steps : ["Reading your request"];
      if (part.state === "output-error") return <Thinking label="Could not build the app" steps={steps} working={false} />;
      if (part.state !== "output-available") return live ? <Thinking label="Building your app" steps={steps} /> : <Thinking label="The build stopped before it finished" steps={steps} working={false} />;
      const app = part.output;
      return (
        <div className="space-y-3">
          <Thinking label="Building your app" doneLabel={`Built ${app.name}`} steps={steps} working={false} />
          <AppReady name={app.name} slug={app.slug} tables={app.tables} />
        </div>
      );
    }

    case "tool-design_view": {
      if (part.state === "output-error") return <p className="text-sm text-bad">Could not design the view: {part.errorText}</p>;
      if (part.state !== "output-available") {
        const steps = ["Reading the app's tables", "Composing the view", "Checking every field and number it uses"];
        return live ? <Thinking label="Designing a view for your situation" steps={steps} /> : <Thinking label="The view was not finished" steps={steps} working={false} />;
      }
      return <ViewPreview view={part.output} />;
    }

    default:
      return null;
  }
}

/**
 * True while the builder is between visible steps: the reply has started but shows nothing yet, or the
 * last tool has finished and the next one has not begun. A "Thinking" line fills the gap.
 */
function waiting(message: BuildChatMessage): boolean {
  const shown = message.parts.filter((p) => p.type !== "step-start" && p.type !== "data-progress" && !(p.type === "text" && !p.text.trim()));
  const last = shown[shown.length - 1];
  if (!last) return true;
  return last.type.startsWith("tool-") && "state" in last && (last.state === "output-available" || last.state === "output-error");
}

/**
 * The conversation. `pending` is true from the moment the person sends until the request is under way (the AI SDK
 * adds the message and flips its status a tick later); together with `busy` it keeps one "Thinking" line on screen
 * from the send until the builder's first visible part, so there is never a blank moment. The line sits after the
 * messages in a fixed place, so it is not redrawn when the reply's (still empty) message appears.
 */
export function BuildChat({
  messages,
  addToolOutput,
  busy,
  pending = false,
  error,
}: {
  messages: BuildChatMessage[];
  addToolOutput: AddToolOutput;
  busy: boolean;
  pending?: boolean;
  error?: string | null;
}) {
  const last = messages[messages.length - 1];
  const thinking = (pending || busy) && (!last || last.role === "user" || waiting(last));
  return (
    <div className="space-y-5 py-4">
      {messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex justify-end">
            <p className="max-w-[80%] whitespace-pre-wrap rounded-[22px] rounded-br-[8px] bg-surface px-4 py-2.5 text-[15px] leading-7 text-ink">
              {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
            </p>
          </div>
        ) : (
          <BuilderTurn key={m.id}>
            {m.parts.map((p, i) => (
              <AssistantPart key={i} message={m} part={p} addToolOutput={addToolOutput} last={m === last} live={busy && m === last} />
            ))}
          </BuilderTurn>
        ),
      )}
      {thinking && (
        <BuilderTurn key="thinking">
          <Thinking label="Thinking" steps={[]} />
        </BuilderTurn>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  );
}
