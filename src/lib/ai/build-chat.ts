/**
 * The Build page chat: Qwen talks with the person and calls four tools.
 *
 *  - show_structure  the tables and columns it proposes, drawn in the browser as a plain table (src/components/StructurePreview.tsx).
 *                    Nothing is built; its input is checked against the product limits (packages/shared/src/build/structure.ts) and kept
 *                    as what the person agreed to, for build_app.
 *  - ask_preference  no `execute`: the question is drawn in the browser as a card (pick one, pick several,
 *                    or type your own) and the person's answer comes back as the tool's output (AI SDK client-side tool).
 *  - build_app       runs the existing BUILD-APP flow (blueprint -> checks -> rows) and reports each real
 *                    stage as a `data-progress` part while it runs. With a base template it adapts that template's
 *                    blueprint to the agreed tables; the new app takes the template's palette and counts as adopted.
 *  - design_view     runs the DESIGN-VIEW flow for one app and returns a preview; the browser draws it with
 *                    the same renderer the Overview uses, and saves it only when the person adds it.
 *
 * Templates come first on /build: a conversation starts from one (the `base`, kept with the conversation). This is
 * the AI SDK's generative UI: every tool part is drawn by a React component we wrote (src/components/BuildChat.tsx);
 * the model chooses tools and fills their inputs, never UI code.
 */
import { tool, type InferUITools, type UIMessage, type UIMessageStreamWriter } from "ai";
import {
  AskPreferenceInput,
  AskPreferenceOutput,
  BuildAppInput,
  DesignViewInput,
  ShowStructureInput,
  type BuildAppOutput,
  type BuildChatDataParts,
  type DesignViewOutput,
  type Equals,
  type ProgressData,
  type SharedBuildChatMessage,
} from "@storelah/shared/build/tools";
import { getAppBundle } from "@/lib/apps";
import { limitErrorMessage } from "@/lib/record-limits";
import { templatesChanged } from "@/lib/templates/cache";
import { carryWidgets, keptThresholds, withoutWidgets } from "@storelah/shared/build/carry-widgets";
import { toBlueprint } from "@/lib/templates/spec";
import { countAdoption, freeAppName, type TemplateDetail } from "@/lib/templates/templates";
import { applyBlueprint, generateBlueprint, type BlueprintBase } from "./blueprint";
import { designView } from "./design-view";
import { structureLines, type Structure } from "./structure";
import { withUsageStep } from "@/lib/usage/context";
import { timeRequest } from "@/lib/usage/queue";
import { UserFacingError } from "@/lib/user-facing-error";

// The tool schemas, outputs and data parts are the shared contract (the Expo app draws the same chat).
export type { ProgressData };

/** The tables shown last in the conversation (the latest show_structure), or null when none was shown yet. */
export function lastStructure(messages: BuildChatMessage[]): Structure | null {
  for (const m of [...messages].reverse()) {
    for (const p of [...m.parts].reverse()) {
      if (p.type === "tool-show_structure" && p.state === "output-available") return p.input;
    }
  }
  return null;
}

/**
 * The base template's blueprint for a build: designed views and widgets left out (the design model writes neither:
 * BlueprintSchema holds it to the builder's types). The widgets come back after it answers (carryWidgets), fitted to
 * the tables it settled on; `kept` names them with their limits and goals so the prompt can say so, and the reply can
 * set those numbers.
 */
export function baseOf(template: Pick<TemplateDetail, "name" | "spec">, agreed: Structure | null): BlueprintBase {
  const components = withoutWidgets(template.spec.components).filter((c) => c.type !== "custom");
  return { name: template.name, blueprint: toBlueprint({ ...template.spec, components }), agreed, kept: keptThresholds(template.spec.components) };
}

/**
 * The chat's tools for one turn. `base` is the template the conversation started from (null for one from before
 * templates came first); `messages` the conversation so far, for the tables already agreed.
 */
export function buildChatTools(
  tenantId: string,
  writer: UIMessageStreamWriter<BuildChatMessage>,
  { base = null, messages = [] }: { base?: TemplateDetail | null; messages?: BuildChatMessage[] } = {},
) {
  // What the person was shown last: updated by show_structure within this turn, read by build_app.
  let agreed = lastStructure(messages);
  return {
    show_structure: tool({
      description:
        "Show the person the tables and columns you propose, as a plain table. Nothing is built. Call it whenever you propose or change the tables.",
      inputSchema: ShowStructureInput,
      execute: async (structure) => {
        agreed = structure;
        return "shown" as const;
      },
      toModelOutput: ({ input }) => ({
        type: "text",
        value: `Shown to the person as a table (nothing is built yet):\n${structureLines(input)}`,
      }),
    }),


    ask_preference: tool({
      description:
        "Ask the person one short question as a card of options. They pick one (or several when `multiple` is true), or type their own answer. Their answer is returned as text.",
      inputSchema: AskPreferenceInput,
      outputSchema: AskPreferenceOutput,
    }),

    build_app: tool({
      description: "Build a tracking app from a complete brief. Returns the new app's name and slug.",
      inputSchema: BuildAppInput,
      execute: async ({ brief }, { toolCallId }): Promise<BuildAppOutput> => {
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
            const generated = await withUsageStep((s) => s ?? "chat", () => generateBlueprint(brief, step, base ? baseOf(base, agreed) : undefined), "build_app");
            const { need } = generated;
            step("Saving tables and components");
            if (!base) return { blueprint: generated.blueprint, need, slug: (await applyBlueprint(tenantId, brief, generated.blueprint)).slug };
            // From a template: a free name (as adopting gives), the template's palette, and one more adoption on its count.
            const name = await freeAppName(tenantId, generated.blueprint.app.name);
            // The template's widgets, left out of what the model saw, put back wherever its tables still hold them.
            // With the person's numbers for them (their budget, their goal), as the model read them from the brief.
            const carried = carryWidgets(generated.blueprint, base.spec.components, generated.kept);
            const blueprint = { ...carried, app: { ...carried.app, name } };
            const { slug } = await applyBlueprint(tenantId, brief, blueprint, { color: base.spec.app.color ?? null, themed: base.spec.app.themed ?? true });
            await countAdoption(tenantId, base.slug).catch((e) => console.error("counting the adoption", e));
            try {
              templatesChanged();
            } catch {
              // Outside a request scope (the stream outlived it): the cached list refreshes on its own within a minute.
            }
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
          if (e instanceof UserFacingError) throw e;
          // Over the table or field limits: the person is told which limit, as /api/apps/generate does.
          const limit = limitErrorMessage(e);
          if (limit) throw new UserFacingError(limit, { cause: e });
          // A model output that failed validation, or a database error from saving: logged, never shown.
          console.error("build_app failed:", e);
          throw new UserFacingError("Could not build that app. Try again, or describe it a little differently.", { cause: e });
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
        "Design one custom Overview view for an app, tailored to the person's scenario, composed from the standard cards, rings, bars, charts and lists. Returns a preview the person can add.",
      inputSchema: DesignViewInput,
      execute: async ({ slug, request }): Promise<DesignViewOutput> => {
        const bundle = await getAppBundle(tenantId, slug);
        if (!bundle) throw new UserFacingError(`No app with slug ${slug}.`);
        // Logged as design_view, as the same request from the app page is.
        const design = () =>
          withUsageStep((s) => s ?? "chat", () => designView(tenantId, bundle, request), "design_view");
        // A draft that still fails its checks after the repair round usually passes on a fresh attempt.
        // Timed as one designed view (build.view.blocks), the retry included.
        const view = await timeRequest("build.view.blocks", async () => {
          try {
            return await design();
          } catch (first) {
            console.warn("design_view: first design failed, trying once more:", (first as Error).message);
            try {
              return await design();
            } catch (second) {
              console.error("design_view failed twice:", (second as Error).message);
              throw new UserFacingError("The design kept referring to things this app doesn't track. Try describing the view differently.");
            }
          }
        });
        return { slug, appName: bundle.app.name, request, ...view };
      },
      // The model learns only what was actually drawn, so its summary cannot promise more than the preview shows.
      toModelOutput: ({ output }) => ({
        type: "text",
        value: `Designed a block view "${output.title}" for ${output.appName}, made of these standard blocks: ${output.config.blocks.map((b) => b.type).join(", ")}. It is composed from fixed cards, not a drawing; it cannot show custom shapes or conditional warnings. The person sees it with an "Add to Overview" button. Describe only these blocks.`,
      }),
    }),
  };
}

export type BuildChatTools = InferUITools<ReturnType<typeof buildChatTools>>;
export type BuildChatMessage = UIMessage<never, BuildChatDataParts, BuildChatTools>;

// The web's chat message must be exactly the shared one: a tool whose input or output drifts fails the type-check here.
const _sameMessage: Equals<BuildChatMessage, SharedBuildChatMessage> = true;
void _sameMessage;
