"use client";

/**
 * The conversation under the home page prompt bar. Each message part is drawn by a component of ours:
 *  - text                 what the builder or the person said
 *  - tool-ask_preference  a question with tappable options; the tap is the tool's output
 *  - tool-build_app       the build's real stages (data-progress parts), then the new app
 *  - tool-design_view     the designed view with example data and "Add to Overview"
 * This is AI SDK generative UI: the model picks tools and fills their inputs; we own every pixel.
 */
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { ChatAddToolOutputFunction } from "ai";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import ThoughtLine from "@/components/reactbits/ThoughtLine";
import { ViewPreview } from "@/components/ViewPreview";
import { cx } from "@/components/ui";
import type { BuildChatMessage, ProgressData } from "@/lib/ai/build-chat";

type AddToolOutput = ChatAddToolOutputFunction<BuildChatMessage>;
type Part = BuildChatMessage["parts"][number];

function progressOf(message: BuildChatMessage, toolCallId: string): ProgressData | undefined {
  const part = message.parts.find((p) => p.type === "data-progress" && p.id === toolCallId);
  return part?.type === "data-progress" ? part.data : undefined;
}

function Thinking({ label, steps, working = true, doneLabel }: { label: string; steps: string[]; working?: boolean; doneLabel?: string }) {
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

/** The builder's side of the conversation: its replies stacked, full width. */
function BuilderTurn({ children }: { children: ReactNode }) {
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

function AssistantPart({ message, part, addToolOutput, last }: { message: BuildChatMessage; part: Part; addToolOutput: AddToolOutput; last: boolean }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <Said>{part.text}</Said> : null;

    case "tool-ask_preference": {
      if (part.state === "input-streaming") return <Thinking label="Thinking of a question" steps={[]} />;
      if (!part.input) return null;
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
      if (part.state !== "output-available") return <Thinking label="Building your app" steps={steps} />;
      const app = part.output;
      return (
        <div className="space-y-3">
          <Thinking label="Building your app" doneLabel={`Built ${app.name}`} steps={steps} working={false} />
          <Link href={`/apps/${app.slug}`} className="group flex items-center justify-between gap-4 rounded-[var(--radius-lg)] bg-surface px-5 py-4 transition hover:bg-surface-2">
            <span className="min-w-0 space-y-1">
              <span className="block text-sm text-ink">{app.name}</span>
              <span className="block truncate text-xs text-ink-3">{app.tables.map((t) => `${t.label}: ${t.fields.join(", ")}`).join(" · ")}</span>
            </span>
            <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.8} className="shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" />
          </Link>
        </div>
      );
    }

    case "tool-design_view": {
      if (part.state === "output-error") return <p className="text-sm text-bad">Could not design the view: {part.errorText}</p>;
      if (part.state !== "output-available") {
        return <Thinking label="Designing a view for your situation" steps={["Reading the app's tables", "Composing the view", "Checking every field and number it uses"]} />;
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

export function BuildChat({ messages, addToolOutput, busy, error }: { messages: BuildChatMessage[]; addToolOutput: AddToolOutput; busy: boolean; error?: string | null }) {
  if (messages.length === 0) return null;
  const last = messages[messages.length - 1];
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
              <AssistantPart key={i} message={m} part={p} addToolOutput={addToolOutput} last={m === last} />
            ))}
            {busy && m === last && waiting(m) && <Thinking label="Thinking" steps={[]} />}
          </BuilderTurn>
        ),
      )}
      {busy && last.role === "user" && (
        <BuilderTurn>
          <Thinking label="Thinking" steps={[]} />
        </BuilderTurn>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  );
}
