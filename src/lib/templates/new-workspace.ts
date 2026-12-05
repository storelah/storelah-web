/**
 * A person's workspace, as their requests and /mcp calls reach it (src/lib/db/tenant.ts): ensureWorkspace's, and a new
 * one comes with To-do (round 93, the founder's 6 Dec "To-do in, Expenses after setup": Expenses waits on Home as a Set
 * up poster, as it needs a salary and a payday). Apart from workspace.ts, which templates.ts imports.
 *
 * Only the call that made the workspace adds To-do (claimWorkspace's one winner under its row lock), through
 * adoptTemplate, so it is the app "Use this template" makes. Other first calls in this process wait for that one, To-do
 * included, so Home's first read already lists it; one on another server instance may answer a moment before To-do is
 * there, and the next read has it. To-do not made (its template not seeded, a database error) is logged and the
 * workspace returned: signing in never fails over it, and Templates still offers To-do.
 */
import { claimWorkspace } from "@/lib/db/workspace";
import { adoptTemplate } from "./templates";

/** The template a new workspace's one app is made from. */
export const NEW_WORKSPACE_TEMPLATE = "todo";

/** First calls in flight, by user: the others wait for the one that may be making the workspace and its To-do. */
const opening = new Map<string, Promise<string>>();

export function accountWorkspace(userId: string, name: string): Promise<string> {
  const pending = opening.get(userId);
  if (pending) return pending;
  const made = open(userId, name).finally(() => opening.delete(userId));
  opening.set(userId, made);
  return made;
}

async function open(userId: string, name: string): Promise<string> {
  const { tenantId, created } = await claimWorkspace(userId, name);
  if (created) await addTodo(tenantId);
  return tenantId;
}

async function addTodo(tenantId: string): Promise<void> {
  try {
    const made = await adoptTemplate(tenantId, NEW_WORKSPACE_TEMPLATE);
    if (!made.ok) console.warn(`new workspace ${tenantId}: To-do not added (${made.status}: ${made.errors.join(" ")})`);
  } catch (e) {
    console.warn(`new workspace ${tenantId}: To-do not added (${e instanceof Error ? e.message : String(e)})`);
  }
}
