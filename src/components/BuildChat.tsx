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
import type { ChatAddToolOutputFunction } from "ai";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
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

function AssistantPart({ message, part, addToolOutput, last }: { message: BuildChatMessage; part: Part; addToolOutput: AddToolOutput; last: boolean }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <p className="whitespace-pre-wrap text-[15px] leading-7 text-ink">{part.text}</p> : null;

    case "tool-ask_preference": {
      if (part.state === "input-streaming") return <Thinking label="Thinking of a question" steps={[]} />;
      if (!part.input) return null;
      const chosen = part.state === "output-available" ? part.output : null;
      const open = part.state === "input-available" && last;
      return (
        <div className="space-y-3">
          <p className="text-[15px] leading-7 text-ink">{part.input.question}</p>
          <div className="flex flex-wrap gap-2">
            {part.input.options?.map((option) => (
              <button
                key={option}
                type="button"
                disabled={!open}
                onClick={() => void addToolOutput({ tool: "ask_preference", toolCallId: part.toolCallId, output: option })}
                className={cx(
                  "rounded-[var(--radius-pill)] px-4 py-2 text-sm transition",
                  chosen === option ? "bg-accent text-accent-ink" : open ? "bg-surface text-ink hover:bg-surface-2" : "bg-surface text-ink-3",
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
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

export function BuildChat({ messages, addToolOutput, busy, error }: { messages: BuildChatMessage[]; addToolOutput: AddToolOutput; busy: boolean; error?: string | null }) {
  if (messages.length === 0) return null;
  const last = messages[messages.length - 1];
  return (
    <div className="space-y-6 py-4">
      {messages.map((m) =>
        m.role === "user" ? (
          <div key={m.id} className="flex justify-end">
            <p className="max-w-[85%] whitespace-pre-wrap rounded-[var(--radius-lg)] bg-surface px-5 py-3 text-[15px] leading-7 text-ink">
              {m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
            </p>
          </div>
        ) : (
          <div key={m.id} className="space-y-4">
            {m.parts.map((p, i) => (
              <AssistantPart key={i} message={m} part={p} addToolOutput={addToolOutput} last={m === last} />
            ))}
          </div>
        ),
      )}
      {busy && last.role === "user" && <Thinking label="Thinking" steps={[]} />}
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  );
}
