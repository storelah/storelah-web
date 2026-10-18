/**
 * What the build chat says about the AI behind what it shows (app-development/04-DESIGN-SYSTEM.md, Accessibility: AI
 * disclosure on designed views and build output). One source for both platforms (the web can read it too), so the
 * wording cannot drift.
 */
import type { SharedBuildChatMessage } from "./tools";

/** Said under the builder's output: its replies, the tables it proposes and the app it makes. */
export const BUILD_AI_DISCLOSURE =
  "Made by AI from your description. Check the tables and columns before you rely on them.";

/** Said under every designed view. */
export const VIEW_AI_DISCLOSURE = "Designed by AI from your request. Check its figures before you rely on them.";

type Part = SharedBuildChatMessage["parts"][number];

/**
 * What a finished reply's part puts on screen, mirroring the build chat: "said" for words, a question card or the
 * proposed tables; "disclosed" for a card that says the disclosure under itself (the proposed tables, the finished app,
 * a designed view); "failed" for a step that broke off or was refused with a failure line; undefined when nothing shows
 * (blank words, a step marker, a refused proposal, a step that never got its input).
 */
function shown(p: Part): "said" | "disclosed" | "failed" | undefined {
  switch (p.type) {
    case "text":
      return p.text.trim() ? "said" : undefined;
    case "tool-show_structure":
      return p.state !== "input-streaming" && p.state !== "output-error" && p.input?.tables ? "disclosed" : undefined;
    case "tool-ask_preference":
      return p.state !== "input-streaming" && p.state !== "output-error" && p.input ? "said" : undefined;
    case "tool-build_app":
    case "tool-design_view":
      return p.state === "output-available" ? "disclosed" : "failed";
    default:
      return undefined;
  }
}

/**
 * Whether the disclosure goes under this builder's finished message: it ends on something the builder said, not on a
 * card that already says it (the same line twice in a row reads as a mistake) and not on a failure line (there is
 * nothing made to check).
 */
export function needsBuildDisclosure(message: SharedBuildChatMessage): boolean {
  if (message.role !== "assistant") return false;
  const end = message.parts.map(shown).filter(Boolean).at(-1);
  return end === "said";
}
