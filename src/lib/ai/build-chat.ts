/**
 * The home page chat: Qwen talks with the person and calls three tools.
 *
 *  - ask_preference  no `execute`: the question is drawn in the browser as a card (pick one, pick several,
 *                    or type your own) and the person's answer comes back as the tool's output (AI SDK client-side tool).
 *  - build_app       runs the existing BUILD-APP flow (blueprint -> checks -> rows) and reports each real
 *                    stage as a `data-progress` part while it runs.
 *  - design_view     runs the DESIGN-VIEW flow for one app and returns a preview; the browser draws it with
 *                    the same renderer the Overview uses, and saves it only when the person adds it.
 *
 * This is the AI SDK's generative UI: every tool part is drawn by a React component we wrote
 * (src/components/BuildChat.tsx); the model chooses tools and fills their inputs, never UI code.
 */
import { tool, type InferUITools, type UIMessage, type UIMessageStreamWriter } from "ai";
import { z } from "zod";
import { getAppBundle } from "@/lib/apps";
import { applyBlueprint, generateBlueprint } from "./blueprint";
import { designCodeView } from "./design-code-view";
import { designView } from "./design-view";
import { withUsageStep } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";

export type ProgressData = { steps: string[]; state: "working" | "done" | "error" };

type DataParts = { progress: ProgressData };

export function buildChatTools(tenantId: string, writer: UIMessageStreamWriter<BuildChatMessage>) {
  return {
    ask_preference: tool({
      description:
        "Ask the person one short question as a card of options. They pick one (or several when `multiple` is true), or type their own answer. Their answer is returned as text.",
      inputSchema: z.object({
        question: z.string().describe("One short question in plain words."),
        options: z.array(z.string()).min(2).max(5).describe("Two to five short answers."),
        multiple: z.boolean().optional().describe("True when more than one answer can apply, e.g. which things to show. Default false: pick one."),
      }),
      outputSchema: z.string(),
    }),

    build_app: tool({
      description: "Build a tracking app from a complete brief. Returns the new app's name and slug.",
      inputSchema: z.object({
        brief: z
          .string()
          .describe(
            "In plain words, in this order: the pain point; what they decide at a glance; their rules with the numbers worked out; then what is tracked, the columns, the category choices exactly as they named them, and the currency.",
          ),
      }),
      execute: async ({ brief }, { toolCallId }) => {
        const steps: string[] = [];
        const report = (state: ProgressData["state"]) => writer.write({ type: "data-progress", id: toolCallId, data: { steps: [...steps], state } });
        const step = (label: string) => {
          steps.push(label);
          report("working");
        };
        try {
          // Re-filed from build_chat to build_app: the cost report counts this as building an app, not chatting.
          // Timed as one app build (build.app) from the blueprint to the saved rows, like the generate route.
          const { blueprint, need, slug } = await timeRequest("build.app", async () => {
            const { blueprint, need } = await withUsageStep((s) => s ?? "chat", () => generateBlueprint(brief, step), "build_app");
            step("Saving tables and components");
            const { slug } = await applyBlueprint(tenantId, brief, blueprint);
            return { blueprint, need, slug };
          });
          steps.push(`Built ${blueprint.app.name}`);
          report("done");
          return {
            slug,
            name: blueprint.app.name,
            description: blueprint.app.description,
            tables: blueprint.collections.map((c) => ({ label: c.label, fields: c.fields.map((f) => f.label) })),
            // What the build understood, so the chat carries the same rules into design_view.
            need,
          };
        } catch (e) {
          steps.push("Could not build it");
          report("error");
          throw e;
        }
      },
      toModelOutput: ({ output }) => ({
        type: "text",
        value:
          `Built "${output.name}" (slug ${output.slug}): ${output.tables.map((t) => `${t.label} [${t.fields.join(", ")}]`).join("; ")}.` +
          ` Built around: ${output.need.decision}${output.need.rules.length ? `; rules: ${output.need.rules.join("; ")}` : ""}.`,
      }),
    }),

    design_view: tool({
      description:
        "Design one custom Overview view for an app, tailored to the person's scenario. Returns a preview the person can add. " +
        "style \"bespoke\" writes a one-off drawing as code (any shape, metaphor or conditional colouring: jars, gauges, heatmaps, timelines, warnings); " +
        "style \"blocks\" composes the standard cards, rings and lists (faster, plainer).",
      inputSchema: z.object({
        slug: z.string().describe("The app's slug."),
        request: z
          .string()
          .describe(
            "The decision the view must answer and the rules with their numbers and colours, in the person's words (e.g. today's spending against the RM38.71 daily ceiling, green within and red over). Keep their own wording for shapes and warnings.",
          ),
        style: z
          .enum(["bespoke", "blocks"])
          .describe("bespoke when the person asks for a drawing, a visual metaphor, a specific shape, or conditional warnings; blocks for plain numbers, lists and progress."),
      }),
      execute: async ({ slug, request, style }) => {
        const bundle = await getAppBundle(tenantId, slug);
        if (!bundle) throw new Error(`No app with slug ${slug}`);
        // Logged as design_view, as the same request from the app page is.
        const design = () =>
          withUsageStep((s) => s ?? "chat", () => (style === "bespoke" ? designCodeView(tenantId, bundle, request) : designView(tenantId, bundle, request)), "design_view");
        // A draft that still fails its checks after the repair round usually passes on a fresh attempt.
        // Timed as one designed view (build.view.code / build.view.blocks), the retry included.
        const view = await timeRequest(style === "bespoke" ? "build.view.code" : "build.view.blocks", async () => {
          try {
            return await design();
          } catch (first) {
            console.warn("design_view: first design failed, trying once more:", (first as Error).message);
            try {
              return await design();
            } catch (second) {
              console.error("design_view failed twice:", (second as Error).message);
              throw new Error("The design kept referring to things this app doesn't track. Try describing the view differently.");
            }
          }
        });
        return { slug, appName: bundle.app.name, request, ...view };
      },
      // The model learns only what was actually drawn, so its summary cannot promise more than the preview shows.
      toModelOutput: ({ output }) => ({
        type: "text",
        value:
          output.kind === "code"
            ? `Designed a bespoke view "${output.title}" for ${output.appName}. What it draws, from its brief: ${output.brief.slice(0, 500)}. The person sees it with an "Add to Overview" button. Describe only what this brief says.`
            : `Designed a block view "${output.title}" for ${output.appName}, made of these standard blocks: ${output.config.blocks.map((b) => b.type).join(", ")}. It is composed from fixed cards, not a drawing; it cannot show custom shapes or conditional warnings. The person sees it with an "Add to Overview" button. Describe only these blocks.`,
      }),
    }),
  };
}

export type BuildChatTools = InferUITools<ReturnType<typeof buildChatTools>>;
export type BuildChatMessage = UIMessage<never, DataParts, BuildChatTools>;
