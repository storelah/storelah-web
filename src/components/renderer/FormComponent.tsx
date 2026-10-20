"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CollectionWithFields } from "@/lib/apps";
import { formEntryData } from "@/lib/form-entry";
import type { FormConfig } from "@/lib/registry/components";
import { Button, Card, CardTitle } from "@/components/ui";
import { LocationInput } from "@/components/LocationInput";
import { labelBesides } from "@storelah/shared/render/titles";
import { MAX_FIELD_TEXT } from "@storelah/shared/registry/fields";
import { entryErrorText } from "@storelah/shared/registry/record-errors";

/** Standalone it renders as a card; `embedded` drops the card so a table can host it. */
export function FormComponent({
  title,
  config,
  collection,
  embedded,
  onSaved,
}: {
  title: string;
  config: FormConfig;
  collection: CollectionWithFields;
  embedded?: boolean;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const fields = config.fields ? config.fields.map((k) => collection.fields.find((f) => f.key === k)!).filter(Boolean) : collection.fields;
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/records", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ collectionId: collection.id, data: formEntryData(collection.fields, values) }),
      });
      const json = await res.json();
      // The record check's words ("/amount must be >= 0") are for code: say which column and how to fix it.
      if (!res.ok) throw new Error(json.error ?? entryErrorText(collection.fields, json.errors ?? []));
      setValues({});
      router.refresh();
      if (onSaved) onSaved();
      else setMsg("Saved.");
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form onSubmit={submit} className="space-y-5">
      {!embedded && <CardTitle hint={labelBesides(collection.label, title)}>{title}</CardTitle>}
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.type === "text" || f.type === "location" ? "sm:col-span-2" : ""}>
            <label className="label">
              {f.label}
              {f.required ? " *" : ""}
              {f.type === "currency" ? ` (${f.options.currency ?? "MYR"})` : f.options.unit ? ` (${f.options.unit})` : ""}
            </label>
            {f.type === "select" ? (
              <select
                className="input"
                required={f.required}
                value={String(values[f.key] ?? "")}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              >
                <option value="">Choose…</option>
                {(f.options.choices ?? []).map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            ) : f.type === "location" ? (
              <LocationInput className="input" value={values[f.key]} placeholder={f.description || undefined} onChange={(v) => setValues({ ...values, [f.key]: v })} />
            ) : f.type === "boolean" ? (
              <label className="input flex cursor-pointer items-center gap-3 text-ink-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-accent"
                  checked={values[f.key] === true}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })}
                />
                Yes
              </label>
            ) : (
              <input
                className="input"
                required={f.required && !((f.type === "date" || f.type === "datetime") && f.options.defaultNow)}
                type={f.type === "number" || f.type === "currency" ? "number" : f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : "text"}
                step="any"
                maxLength={f.type === "text" ? MAX_FIELD_TEXT : undefined}
                placeholder={f.description || undefined}
                value={String(values[f.key] ?? "")}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={busy}>{config.submitLabel ?? "Add"}</Button>
        {msg && <span className="text-sm text-ink-2">{msg}</span>}
      </div>
    </form>
  );

  return embedded ? form : <Card>{form}</Card>;
}
