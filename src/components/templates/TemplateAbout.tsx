/**
 * Above a template's preview, in plain words: who it suits ("Good for": its own line, else its description), the tables
 * it makes with each column and a simple type hint ("What you'll store"), and the Overview's cards with their kind
 * ("What you'll see"). All but the first are read off the spec (describe.ts), so a template anyone publishes gets the
 * same. Three columns on a wide screen, stacked on a phone. No state: renders on the server.
 */
import type { ReactNode } from "react";
import type { TemplateSpec } from "@/lib/templates/spec";
import { overviewCards, storedTables } from "./describe";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h2 className="text-xs font-medium text-ink-3">{title}</h2>
      {children}
    </section>
  );
}

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
const plural = (n: number, one: string, many: string) => (n === 1 ? `a ${one}` : `${n} ${many}`);

export function TemplateAbout({ goodFor, spec }: { goodFor: string; spec: TemplateSpec }) {
  const tables = storedTables(spec);
  const { cards, forms, tables: lists } = overviewCards(spec);
  const extras = [forms ? plural(forms, "form to add entries", "forms to add entries") : null, lists ? plural(lists, "table to browse them", "tables to browse them") : null].filter(Boolean);

  return (
    <div className="grid gap-x-10 gap-y-8 border-y border-line py-7 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
      {goodFor && (
        <Section title="Good for">
          <p className="text-base leading-relaxed text-ink text-pretty">{goodFor}</p>
        </Section>
      )}

      <Section title="What you'll store">
        <ul className="space-y-4">
          {tables.map((t) => (
            <li key={t.key} className="space-y-1">
              <p className="text-sm font-medium text-ink">{t.label}</p>
              <p className="text-sm leading-relaxed text-ink-2">
                {t.fields.map((f, i) => (
                  <span key={f.key}>
                    {f.label}
                    <span className="text-ink-3"> ({f.hint})</span>
                    {i < t.fields.length - 1 ? ", " : ""}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="What you'll see">
        {cards.length > 0 && (
          <ul className="divide-y divide-line">
            {cards.map((c, i) => (
              <li key={`${c.title}-${i}`} className="flex items-baseline justify-between gap-4 py-2 first:pt-0">
                <span className="min-w-0 truncate text-sm text-ink">{c.title}</span>
                <span className="shrink-0 text-xs text-ink-3">{c.kind}</span>
              </li>
            ))}
          </ul>
        )}
        {extras.length > 0 && <p className="text-xs leading-5 text-ink-3">{sentence(cards.length ? `Plus ${extras.join(" and ")}` : extras.join(" and "))}</p>}
      </Section>
    </div>
  );
}
