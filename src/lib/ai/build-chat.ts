/**
 * The home page chat: Qwen talks with the person and calls three tools.
 *
 *  - ask_preference  no `execute`: the question is drawn in the browser as tappable options and the
 *                    person's answer comes back as the tool's output (AI SDK client-side tool).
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
import { designView } from "./design-view";

export type ProgressData = { steps: string[]; state: "working" | "done" | "error" };

type DataParts = { progress: ProgressData };

export function buildChatTools(tenantId: string, writer: UIMessageStreamWriter<BuildChatMessage>) {
  return {
    ask_preference: tool({
      description: "Ask the person one short question with 2 to 4 tappable options. Their choice is returned.",
      inputSchema: z.object({
        question: z.string().describe("One short question in plain words."),
        options: z.array(z.string()).min(2).max(4).describe("Two to four short answers."),
      }),
      outputSchema: z.string(),
    }),

    build_app: tool({
      description: "Build a tracking app from a complete brief. Returns the new app's name and slug.",
      inputSchema: z.object({ brief: z.string().describe("Everything the app should track, in plain words, including the person's preferences.") }),
      execute: async ({ brief }, { toolCallId }) => {
        const steps: string[] = [];
        const report = (state: ProgressData["state"]) => writer.write({ type: "data-progress", id: toolCallId, data: { steps: [...steps], state } });
        const step = (label: string) => {
          steps.push(label);
          report("working");
        };
        try {
          const { blueprint } = await generateBlueprint(brief, step);
          step("Saving tables and components");
          const { slug } = await applyBlueprint(tenantId, brief, blueprint);
          steps.push(`Built ${blueprint.app.name}`);
          report("done");
          return {
            slug,
            name: blueprint.app.name,
            description: blueprint.app.description,
            tables: blueprint.collections.map((c) => ({ label: c.label, fields: c.fields.map((f) => f.label) })),
          };
        } catch (e) {
          steps.push("Could not build it");
          report("error");
          throw e;
        }
      },
      toModelOutput: ({ output }) => ({ type: "text", value: `Built "${output.name}" (slug ${output.slug}): ${output.tables.map((t) => `${t.label} [${t.fields.join(", ")}]`).join("; ")}.` }),
    }),

    design_view: tool({
      description: "Design one custom Overview view for an app, tailored to the person's scenario. Returns a preview the person can add.",
      inputSchema: z.object({
        slug: z.string().describe("The app's slug."),
        request: z.string().describe("What the person wants to see at a glance and why, in plain words."),
      }),
      execute: async ({ slug, request }) => {
        const bundle = await getAppBundle(tenantId, slug);
        if (!bundle) throw new Error(`No app with slug ${slug}`);
        const view = await designView(tenantId, bundle, request);
        return { slug, appName: bundle.app.name, ...view };
      },
      // The model only needs to know what was designed; the preview data stays in the browser.
      toModelOutput: ({ output }) => ({
        type: "text",
        value: `Designed the view "${output.title}" for ${output.appName}: ${output.config.blocks.map((b) => b.type).join(", ")}. The person sees a preview with an "Add to Overview" button.`,
      }),
    }),
  };
}

export type BuildChatTools = InferUITools<ReturnType<typeof buildChatTools>>;
export type BuildChatMessage = UIMessage<never, DataParts, BuildChatTools>;
