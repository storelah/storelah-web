"use client";

/**
 * The "Show in app builder" column of the models list: a checkbox that saves on click (Payload 3 has no inline
 * editing in its list view), through Payload's own REST API, so the collection's hooks (validation, cache
 * invalidation) run as for a save from the edit page. Models the builder cannot run show a dash.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast, useConfig } from "@payloadcms/ui";
import type { DefaultCellComponentProps } from "payload";
import { isBuildModel } from "@/lib/ai/models";

export function BuildEnabledCell({ cellData, rowData, collectionSlug }: DefaultCellComponentProps) {
  const { config } = useConfig();
  const router = useRouter();
  const [on, setOn] = useState(!!cellData);
  const [saving, setSaving] = useState(false);

  if (!isBuildModel(rowData.modelId) && !on) return <span aria-label="Not a builder model">—</span>;

  const toggle = async (next: boolean) => {
    setOn(next);
    setSaving(true);
    try {
      const res = await fetch(`${config.routes.api}/${collectionSlug}/${rowData.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ buildEnabled: next }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { errors?: { message?: string; data?: { errors?: { message?: string }[] } }[] } | null;
        const first = body?.errors?.[0];
        throw new Error(first?.data?.errors?.[0]?.message ?? first?.message ?? `Saving failed (${res.status}).`);
      }
      toast.success(`${rowData.modelId} ${next ? "shown in" : "hidden from"} the app builder.`);
      router.refresh();
    } catch (e) {
      setOn(!next);
      toast.error(e instanceof Error ? e.message : "Saving failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <input
      type="checkbox"
      checked={on}
      disabled={saving}
      aria-label={`Show ${rowData.modelId} in the app builder`}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => void toggle(e.target.checked)}
      style={{ width: 16, height: 16, cursor: saving ? "progress" : "pointer" }}
    />
  );
}
