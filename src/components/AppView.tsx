"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CaptureDock } from "@/components/CaptureDock";
import { CaptureLog } from "@/components/CaptureLog";
import { CaptureResult, type CaptureResponse } from "@/components/CaptureResult";
import { Renderer } from "@/components/renderer/Renderer";
import { cx, Segmented } from "@/components/ui";
import type { AppBundle } from "@/lib/apps";
import type { Capture, RecordRow } from "@/lib/db/schema";

type View = "overview" | "entries" | "captures" | "schema";

export function AppView({ bundle, records, captures }: { bundle: AppBundle; records: RecordRow[]; captures: Capture[] }) {
  const router = useRouter();
  const [view, setView] = useState<View>("overview");
  const [result, setResult] = useState<CaptureResponse | null>(null);

  // Refresh server data whenever a capture lands so cards, charts and tables update.
  useEffect(() => {
    if (result?.capture.status === "saved") router.refresh();
  }, [result, router]);

  const only = (types: string[]) => ({ ...bundle, components: bundle.components.filter((c) => types.includes(c.type)) });

  return (
    <div className="space-y-6">
      <Segmented
        label="View"
        items={[
          { value: "overview", label: "Overview" },
          { value: "entries", label: "Entries" },
          { value: "captures", label: "Captures" },
          { value: "schema", label: "Schema" },
        ]}
        value={view}
        onChange={setView}
      />

      <AnimatePresence mode="wait">
        {result && (
          <motion.div key={result.capture.id} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            <CaptureResult
              result={result}
              onChange={(r) => {
                setResult(r);
                router.refresh();
              }}
              onClose={() => setResult(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        {view === "overview" && <Renderer bundle={only(["summary_card", "chart", "calendar"])} records={records} />}
        {view === "entries" && <Renderer bundle={only(["form", "table"])} records={records} />}
        {view === "captures" && <CaptureLog captures={captures} />}
        {view === "schema" && <SchemaView bundle={bundle} />}
      </motion.div>

      <CaptureDock appId={bundle.app.id} onResult={setResult} />
    </div>
  );
}

const TYPE_LABEL: Record<string, string> = {
  text: "Text",
  number: "Number",
  currency: "Money",
  date: "Date",
  datetime: "Date & time",
  boolean: "Yes / no",
  select: "Choice",
};

function SchemaView({ bundle }: { bundle: AppBundle }) {
  return (
    <div className="space-y-10">
      {bundle.collections.map((c) => (
        <section key={c.id} className="space-y-3">
          <div>
            <h2 className="text-lg font-normal tracking-tight text-ink">{c.label}</h2>
            {c.description && <p className="mt-1 text-sm text-ink-2">{c.description}</p>}
          </div>
          <SchemaTable
            head={["Field", "Key", "Type", "Required", "Options"]}
            rows={c.fields.map((f) => [
              <span key="l" className="font-medium text-ink">
                {f.label}
              </span>,
              <code key="k" className="font-mono text-xs text-ink-2">
                {f.key}
              </code>,
              TYPE_LABEL[f.type] ?? f.type,
              f.required ? (
                "Yes"
              ) : (
                <span key="r" className="text-ink-3">
                  No
                </span>
              ),
              f.options.choices?.length
                ? f.options.choices.map((ch) => ch.label).join(", ")
                : f.type === "currency"
                  ? (f.options.currency ?? "MYR")
                  : (f.options.unit ?? (
                      <span key="o" className="text-ink-3">
                        —
                      </span>
                    )),
            ])}
          />
        </section>
      ))}
      <section className="space-y-3">
        <h2 className="text-lg font-normal tracking-tight text-ink">Components</h2>
        <SchemaTable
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

function SchemaTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line">
      <table className="w-full text-sm">
        <thead className="bg-surface">
          <tr className="text-left text-xs text-ink-3">
            {head.map((h) => (
              <th key={h} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((cell, j) => (
                <td key={j} className={cx("px-4 py-3 align-top text-ink-2", j < r.length - 1 && "whitespace-nowrap")}>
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
