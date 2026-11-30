/**
 * To-do's tables as revision 8 had them, before round 51's priority (revision 9): Work with its type (Meeting, Email,
 * Task, Idea) after What, Personal with none, and neither with a priority. An app made before revision 9 keeps Work's
 * type and its values once upgraded (scripts/templates-upgrade.ts never removes a field), and its older cards still
 * name it, so they are checked against these.
 */
import { TO_DO_SPEC } from "../src/templates/todo";

/** Work's type, as revisions 1 to 8 had it. */
export const WORK_TYPE = {
  key: "type",
  label: "Type",
  type: "select" as const,
  description:
    "What kind of to-do it is: a meeting or a call is Meeting, writing to someone Email, something to keep for later Idea, anything else to do Task",
  options: {
    choices: [
      { value: "meeting", label: "Meeting" },
      { value: "email", label: "Email" },
      { value: "task", label: "Task" },
      { value: "idea", label: "Idea" },
    ],
  },
};

/** Each list's fields at revision 8: no priority, and Work's type second. */
export const R8_COLLECTIONS = TO_DO_SPEC.collections.map((c) => {
  const fields = c.fields.filter((f) => f.key !== "priority");
  return { ...c, fields: c.key === "work" ? [fields[0], WORK_TYPE, ...fields.slice(1)] : fields };
});
