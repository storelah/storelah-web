/**
 * The Build page chat's tool contract, the part both apps read: each tool's input schema (what the model fills), the
 * outputs the browser draws, the `data-progress` part build_app streams, and the chat's message type. The web's
 * src/lib/ai/build-chat.ts runs the tools (blueprint, rows, designed views) over these schemas and checks at compile
 * time that its own message type equals `SharedBuildChatMessage`, so the two cannot drift.
 *
 * Timestamps are as the server holds them (a Date); over the wire, JSON carries them as ISO strings.
 */
import type { UIMessage } from "ai";
import { z } from "zod";
import type { CustomResult } from "../records/component-data";
import type { CustomConfig } from "../registry/custom";
import type { PreviewCollection } from "../templates/preview-data";
import type { Need } from "./need";
import { StructureSchema, type Structure } from "./structure";

/** show_structure: the tables and columns proposed (./structure.ts); nothing is built. */
export const ShowStructureInput = StructureSchema;

/** ask_preference: a question drawn as a card; the person's answer comes back as the output. */
export const AskPreferenceInput = z.object({
  question: z.string().describe("One short question in plain words."),
  // Five asked for in the prompt; a sixth is tolerated rather than failing the turn over it.
  options: z.array(z.string()).min(2).max(6).describe("Two to five short answers."),
  multiple: z
    .boolean()
    .optional()
    .describe("True when more than one answer can apply, e.g. which things to show. Default false: pick one."),
});
export const AskPreferenceOutput = z.string();

/** build_app: a complete brief in, the new app out. */
export const BuildAppInput = z.object({
  brief: z
    .string()
    .describe(
      "In plain words, in this order: the pain point; what they decide at a glance; their rules with the numbers worked out; then what is tracked, the columns, the category choices exactly as they named them, and the currency.",
    ),
});

/** design_view: one custom Overview view for an app. */
export const DesignViewInput = z.object({
  slug: z.string().describe("The app's slug."),
  request: z
    .string()
    .describe(
      "The decision the view must answer and the rules with their numbers and colours, in the person's words (e.g. today's spending against the RM38.71 daily ceiling, green within and red over). Keep their own wording for shapes and warnings.",
    ),
});

/** build_app's progress, streamed as a `data-progress` part while it runs. */
export type ProgressData = { steps: string[]; state: "working" | "done" | "error" };

export type BuildChatDataParts = { progress: ProgressData };

/** What build_app returns: the new app, its tables and the need the build understood. */
export type BuildAppOutput = {
  slug: string;
  name: string;
  description: string;
  tables: { label: string; fields: string[] }[];
  need: Need;
};

/** A designed block view as a preview (the web's src/lib/ai/design-view.ts DesignedView). */
export type DesignedView = {
  kind: "blocks";
  title: string;
  config: CustomConfig;
  preview: Record<string, CustomResult>;
  example: boolean;
  collection: PreviewCollection;
};

/** What design_view returns: the preview, with the app and the request it answers. */
export type DesignViewOutput = { slug: string; appName: string; request: string } & DesignedView;

/** The chat's tools as the browser sees them: input and output per tool. */
export type SharedBuildChatTools = {
  show_structure: { input: Structure; output: "shown" };
  ask_preference: { input: z.infer<typeof AskPreferenceInput>; output: string };
  build_app: { input: z.infer<typeof BuildAppInput>; output: BuildAppOutput };
  design_view: { input: z.infer<typeof DesignViewInput>; output: DesignViewOutput };
};

export type SharedBuildChatMessage = UIMessage<never, BuildChatDataParts, SharedBuildChatTools>;

/** `true` only when A and B are the same type (not merely assignable either way): for compile-time drift checks. */
export type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
