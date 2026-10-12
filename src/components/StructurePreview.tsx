/**
 * The tables the builder proposes in the chat (the show_structure tool, src/lib/ai/structure.ts), drawn as plain,
 * read-only tables: per table its name, then one row per column with what goes in it, in the template pages' wording
 * (describe.ts: "choice: chest, back, legs", "number, kg", "amount in RM"). Nothing here links anywhere: the app is
 * not built yet. The only way into the app is "Open app", once it is (BuildChat's AppReady).
 */
import { fieldHint } from "@/components/templates/describe";
import { asTemplateField, type Structure } from "@/lib/ai/structure";

/** Every choice of a proposal is named: the person is deciding on them. */
const ALL_CHOICES = 8;

export function StructurePreview({ structure, label = "Proposed tables" }: { structure: Structure; label?: string }) {
  return (
    <div className="max-w-xl space-y-2">
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <div className="space-y-3">
        {structure.tables.map((t, ti) => (
          <section key={`${t.name}-${ti}`} className="overflow-hidden rounded-[var(--radius-lg)] border border-line">
            <div className="flex items-baseline justify-between gap-3 bg-surface px-4 py-2.5">
              <h3 className="min-w-0 truncate text-sm font-medium text-ink">{t.name}</h3>
              <span className="shrink-0 text-xs text-ink-3">{t.fields.length === 1 ? "1 column" : `${t.fields.length} columns`}</span>
            </div>
            <table className="w-full text-sm">
              <caption className="sr-only">Columns of {t.name}</caption>
              <tbody className="divide-y divide-line">
                {t.fields.map((f, fi) => (
                  <tr key={`${f.name}-${fi}`}>
                    <th scope="row" className="w-[45%] px-4 py-2 text-left align-top font-normal text-ink">
                      {f.name}
                    </th>
                    <td className="px-4 py-2 align-top text-ink-3">{fieldHint(asTemplateField(f), ALL_CHOICES)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </div>
  );
}
