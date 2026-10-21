"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { AppBundle, CollectionWithFields } from "@/lib/apps";
import type { Field, FieldType } from "@/lib/db/schema";
import { FIELD_TYPES } from "@storelah/shared/domain/enums";
import { FIELD_TYPE_SHORT_LABELS, fieldOptionsSummary } from "@storelah/shared/registry/fields";
import { MAX_FIELDS_PER_TABLE } from "@/lib/limits";
import { planFieldRemoval } from "@/lib/registry/dependents";
import { Button, cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";

const TYPE_LABEL = FIELD_TYPE_SHORT_LABELS;

const dash = <span className="text-ink-3">—</span>;

/**
 * The Structure view: every table with its columns, and the components built on them.
 * Columns can be added and removed here, and each column's context (the line voice entries
 * are filled from) edited. All are row operations on the server (an INSERT, a DELETE or an
 * UPDATE in `fields`), never a migration.
 */
export function SchemaEditor({ bundle }: { bundle: AppBundle }) {
  return (
    <div className="space-y-10">
      <p className="max-w-2xl text-sm text-ink-2">
        How this app is put together. It was set up for you from your description, so there is usually nothing to change here.
      </p>
      {bundle.collections.map((c) => (
        <CollectionSchema key={c.id} collection={c} bundle={bundle} />
      ))}
      <section className="space-y-3">
        <h2 className="text-lg font-normal tracking-tight text-ink">Components</h2>
        <SchemaTable
          hideOnPhone={[2]}
          head={["Title", "Type", "Version", "Status"]}
          rows={bundle.components.map((comp) => [
            <span key="t" className="font-medium text-ink">
              {comp.title}
            </span>,
            <code key="c" className="font-mono text-xs text-ink-2">
              {comp.type}
            </code>,
            `v${comp.version}`,
            comp.valid ? (
              <span key="s" className="text-ok">
                Valid
              </span>
            ) : (
              <span key="s" className="text-bad" title={comp.errors.join("; ")}>
                Invalid
              </span>
            ),
          ])}
        />
      </section>
    </div>
  );
}

function CollectionSchema({ collection, bundle }: { collection: CollectionWithFields; bundle: AppBundle }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Field | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastColumn = collection.fields.length <= 1;
  // A table from before the limit may hold more; it keeps them but cannot get another.
  const full = collection.fields.length >= MAX_FIELDS_PER_TABLE;

  // The same plan the server applies, computed here so the user sees it before confirming.
  const impact = removing
    ? planFieldRemoval(
        bundle.components.filter((c) => c.valid),
        collection.key,
        removing.key,
        collection.fields.filter((f) => f.id !== removing.id),
        removing.type,
      )
    : null;

  async function remove(field: Field) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/collections/${collection.id}/fields/${field.id}`, { method: "DELETE" });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not remove the column.");
      setRemoving(null);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-normal tracking-tight text-ink">{collection.label}</h2>
          {collection.description && <p className="mt-1 text-sm text-ink-2">{collection.description}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Button size="sm" variant={adding ? "ghost" : "secondary"} onClick={() => setAdding((a) => !a)} aria-expanded={adding} disabled={full && !adding}>
            {adding ? "Cancel" : "+ Add column"}
          </Button>
          {full && <span className="text-xs text-ink-3">{MAX_FIELDS_PER_TABLE} columns max</span>}
        </div>
      </div>

      {adding && !full && <AddColumn collectionId={collection.id} onDone={() => setAdding(false)} />}

      <SchemaTable
        hideOnPhone={[1, 3]}
        head={["Column", "Key", "Type", "Options", ""]}
        rows={collection.fields.map((f) => [
          <div key="l" className="min-w-0 sm:min-w-56 sm:whitespace-normal">
            <span className="font-medium text-ink">{f.label}</span>
            <FieldContext collectionId={collection.id} field={f} />
          </div>,
          <code key="k" className="font-mono text-xs text-ink-2">
            {f.key}
          </code>,
          TYPE_LABEL[f.type] ?? f.type,
          fieldOptionsSummary(f) ?? dash,
          <button
            key="x"
            type="button"
            disabled={lastColumn}
            title={lastColumn ? "A table needs at least one column" : undefined}
            onClick={() => {
              setError(null);
              setRemoving(f);
            }}
            className="text-xs text-ink-3 transition hover:text-bad disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-ink-3"
          >
            Remove
          </button>,
        ])}
      />

      <Modal open={removing != null} onClose={busy ? undefined : () => setRemoving(null)} label="Remove column">
        {removing && impact && (
          <div className="space-y-4">
            <h3 className="pr-8 text-lg font-normal tracking-tight text-ink">Remove “{removing.label}”?</h3>
            <p className="text-sm text-ink-2">
              The column and its values are deleted from every entry in {collection.label}. This cannot be undone.
            </p>
            {impact.remove.length > 0 && (
              <div className="text-sm text-ink-2">
                <p>These need the column and are removed with it:</p>
                <ul className="mt-1 list-disc pl-5 text-ink">
                  {impact.remove.map((c) => (
                    <li key={c.id}>{c.title}</li>
                  ))}
                </ul>
              </div>
            )}
            {error && <p className="text-sm text-bad">{error}</p>}
            <div className="flex gap-2">
              <Button variant="danger" onClick={() => remove(removing)} disabled={busy}>
                {busy ? "Removing…" : "Remove column"}
              </Button>
              <Button variant="secondary" onClick={() => setRemoving(null)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

/**
 * A column's context under its name: what goes in it, which voice and text entries are filled from. Click to edit;
 * saved empty, a new one is written for the person from the table (PATCH .../fields/[fieldId]).
 */
function FieldContext({ collectionId, field }: { collectionId: string; field: Field }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(field.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setText(field.description);
    setError(null);
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/collections/${collectionId}/fields/${field.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: text.trim() }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not save it.");
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={open}
        title="Edit what goes in this column"
        className="mt-0.5 block text-left text-xs text-ink-2 underline-offset-2 transition hover:text-ink hover:underline"
      >
        {field.description.trim() || <span className="text-ink-3">Add what goes in it</span>}
      </button>
    );
  }

  return (
    <form onSubmit={save} className="mt-2 space-y-2">
      <input
        className="input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="What goes in it"
        aria-label={`What goes in ${field.label}`}
        maxLength={200}
        autoFocus
        disabled={busy}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) setEditing(false);
        }}
      />
      <p className="text-xs text-ink-3">Voice entries fill the column from this. Leave it empty and it will be written for you.</p>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
          Cancel
        </Button>
        {error && <span className="text-xs text-bad">{error}</span>}
      </div>
    </form>
  );
}

function AddColumn({ collectionId, onDone }: { collectionId: string; onDone: () => void }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [choices, setChoices] = useState("");
  const [unit, setUnit] = useState("");
  const [currency, setCurrency] = useState("MYR");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/collections/${collectionId}/fields`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label, type, choices: choices.split(","), unit, currency, description }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not add the column.");
      router.refresh();
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface space-y-4 p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Column name</label>
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Location" maxLength={60} autoFocus />
        </div>
        <div>
          <label className="label">Type</label>
          <select className="input" value={type} onChange={(e) => setType(e.target.value as FieldType)}>
            {FIELD_TYPES.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        {type === "select" && (
          <div className="sm:col-span-2">
            <label className="label">Choices, separated by commas</label>
            <input className="input" value={choices} onChange={(e) => setChoices(e.target.value)} placeholder="e.g. Home, Office, Outside" />
          </div>
        )}
        {type === "number" && (
          <div>
            <label className="label">Unit (optional)</label>
            <input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. kg" maxLength={20} />
          </div>
        )}
        {type === "currency" && (
          <div>
            <label className="label">Currency</label>
            <input className="input" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3} />
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="label">What goes in it (optional)</label>
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Where the purchase was made" maxLength={200} />
          <p className="mt-1 text-xs text-ink-3">Voice entries fill the column from this. Leave it empty and it will be written for you.</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={busy || !label.trim()}>{busy ? "Adding…" : "Add column"}</Button>
        <span className="text-sm text-ink-3">Existing entries get an empty value for it.</span>
        {error && <span className="text-sm text-bad">{error}</span>}
      </div>
    </form>
  );
}

/** `hideOnPhone` lists column indexes left out below the `sm` breakpoint, so the table fits without scrolling. */
function SchemaTable({ head, rows, hideOnPhone = [] }: { head: string[]; rows: ReactNode[][]; hideOnPhone?: number[] }) {
  const phone = (i: number) => hideOnPhone.includes(i) && "max-sm:hidden";
  return (
    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line">
      <table className="w-full text-sm">
        <thead className="bg-surface">
          <tr className="text-left text-xs text-ink-3">
            {head.map((h, i) => (
              <th key={i} className={cx("px-4 py-3 font-medium", phone(i))}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((cell, j) => (
                <td key={j} className={cx("px-4 py-3 align-top text-ink-2", j < r.length - 1 && "sm:whitespace-nowrap", j === r.length - 1 && r.length === 5 && "text-right", phone(j))}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
