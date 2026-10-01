"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { RecordRow } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import type { TableConfig } from "@/lib/registry/components";
import { Button, Card, CardTitle } from "@/components/ui";
import { formatValue } from "@/lib/aggregate";

/** `addForm` (render prop, given a close callback) puts an "Add entry" toggle in the card header. */
export function TableComponent({
  title,
  config,
  collection,
  records,
  addForm,
}: {
  title: string;
  config: TableConfig;
  collection: CollectionWithFields;
  records: RecordRow[];
  addForm?: (close: () => void) => ReactNode;
}) {
  const [adding, setAdding] = useState(false);
  const fields = config.columns.map((k) => collection.fields.find((f) => f.key === k)).filter((f): f is NonNullable<typeof f> => !!f);
  let rows = [...records];
  if (config.sort) {
    const { field, direction } = config.sort;
    rows.sort((a, b) => {
      const av = a.data[field] as string | number | undefined;
      const bv = b.data[field] as string | number | undefined;
      const cmp = av == null ? 1 : bv == null ? -1 : av < bv ? -1 : av > bv ? 1 : 0;
      return direction === "asc" ? cmp : -cmp;
    });
  }
  rows = rows.slice(0, config.limit ?? 50);
  const cell = "px-4 py-3";
  return (
    <Card className="lg:col-span-2">
      <CardTitle
        hint={
          addForm && (
            <Button size="sm" variant={adding ? "ghost" : "primary"} onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
              {adding ? "Cancel" : "+ Add entry"}
            </Button>
          )
        }
      >
        {title}
      </CardTitle>
      <AnimatePresence initial={false}>
        {adding && addForm && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="overflow-hidden"
          >
            <div className="pb-6 pt-2">{addForm(() => setAdding(false))}</div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface">
            <tr className="text-left text-xs text-ink-3">
              <th className={`${cell} w-16 font-medium`}>ID</th>
              {fields.map((f) => (
                <th key={f.key} className={`${cell} font-medium`}>
                  {f.label}
                </th>
              ))}
              <th className={`${cell} font-medium`}>Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={fields.length + 2} className="px-4 py-10 text-center text-ink-3">
                  No entries yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className={`${cell} font-mono text-xs text-ink-3`}>#{r.seq}</td>
                  {fields.map((f) => (
                    <td key={f.key} className={`${cell} text-ink`}>
                      {formatValue(r.data[f.key], f)}
                    </td>
                  ))}
                  <td className={`${cell} text-xs text-ink-3`}>{r.source}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-3">
        {records.length} {records.length === 1 ? "entry" : "entries"}
      </p>
    </Card>
  );
}
