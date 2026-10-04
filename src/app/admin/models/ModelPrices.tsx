"use client";

/**
 * The model catalogue with editable prices. Each row saves on its own (PATCH /api/admin/models/<id>); a new price
 * costs calls logged from then on, while calls already logged keep the cost they were written with.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, CardTitle, Chip, Empty, cx } from "@/components/ui";
import type { modelsWithUsage } from "@/lib/usage/report";
import { TableScroll, td, th } from "../usage/CallsTable";
import { cost, tokens } from "../usage/usage-format";

type ModelRow = Awaited<ReturnType<typeof modelsWithUsage>>[number];

const input = "h-9 w-24 rounded-[var(--radius-sm)] border border-line bg-bg px-2.5 text-right text-sm tabular-nums text-ink focus:border-line-strong focus:outline-none";

function Row({ model }: { model: ModelRow }) {
  const router = useRouter();
  const [inPrice, setInPrice] = useState(String(model.inputPricePerMTok));
  const [outPrice, setOutPrice] = useState(String(model.outputPricePerMTok));
  const [currency, setCurrency] = useState(model.currency);
  const [active, setActive] = useState(model.active);
  const [state, setState] = useState<{ saving?: boolean; error?: string; saved?: boolean }>({});

  const valid = (v: string) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0;
  const dirty = Number(inPrice) !== model.inputPricePerMTok || Number(outPrice) !== model.outputPricePerMTok || currency !== model.currency || active !== model.active;
  const ok = valid(inPrice) && valid(outPrice) && /^[A-Za-z]{3}$/.test(currency);

  async function save() {
    setState({ saving: true });
    try {
      const res = await fetch(`/api/admin/models/${model.id.split("/").map(encodeURIComponent).join("/")}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inputPricePerMTok: Number(inPrice), outputPricePerMTok: Number(outPrice), currency: currency.toUpperCase(), active }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setState({ error: json.error ?? `Could not save (${res.status}).` });
      setState({ saved: true });
      router.refresh();
    } catch {
      setState({ error: "Could not reach the server." });
    }
  }

  return (
    <tr className={cx("border-b border-line last:border-0", !active && "text-ink-3")}>
      <td className={td}>
        <span className="font-mono text-xs">{model.id}</span>
        <span className="block text-xs text-ink-3">
          {model.label && model.label !== model.id ? `${model.label} · ` : ""}
          {model.provider}
        </span>
      </td>
      <td className={cx(td, "text-right")}>
        <input aria-label={`Input price for ${model.id}`} inputMode="decimal" className={cx(input, !valid(inPrice) && "border-bad")} value={inPrice} onChange={(e) => setInPrice(e.target.value)} />
      </td>
      <td className={cx(td, "text-right")}>
        <input aria-label={`Output price for ${model.id}`} inputMode="decimal" className={cx(input, !valid(outPrice) && "border-bad")} value={outPrice} onChange={(e) => setOutPrice(e.target.value)} />
      </td>
      <td className={td}>
        <input aria-label={`Currency for ${model.id}`} maxLength={3} className={cx(input, "w-16 text-left uppercase")} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
      </td>
      <td className={td}>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
          {active ? "Active" : "Off"}
        </label>
      </td>
      <td className={cx(td, "text-right")}>{model.calls.toLocaleString("en-US")}</td>
      <td className={cx(td, "text-right")}>
        {tokens(model.inputTokens)} <span className="text-ink-3">/</span> {tokens(model.outputTokens)}
      </td>
      <td className={cx(td, "text-right")}>{cost(model.cost, model.currency)}</td>
      <td className={td}>
        <div className="flex items-center gap-2">
          <Button size="sm" variant={dirty ? "primary" : "secondary"} disabled={!dirty || !ok || state.saving} onClick={save}>
            {state.saving ? "Saving…" : "Save"}
          </Button>
          {state.error && <span className="max-w-48 text-xs whitespace-normal text-bad">{state.error}</span>}
          {state.saved && !dirty && <span className="text-xs text-ok">Saved</span>}
        </div>
      </td>
    </tr>
  );
}

export function ModelPrices({ models }: { models: ModelRow[] }) {
  const unpriced = models.filter((m) => m.active && m.inputPricePerMTok === 0 && m.outputPricePerMTok === 0).length;
  return (
    <Card>
      <CardTitle hint={unpriced ? <Chip tone="warn">{unpriced} active model{unpriced === 1 ? "" : "s"} without a price</Chip> : "Price per 1M tokens"}>Models</CardTitle>
      <p className="mb-4 max-w-2xl text-sm text-ink-2">
        Prices per million tokens. A new price applies to calls logged from now on; past calls keep the cost they were logged with. Models the app calls that are not
        listed here are added at zero automatically.
      </p>
      {models.length === 0 ? (
        <Empty>No models yet. Run pnpm models:seed.</Empty>
      ) : (
        <TableScroll minWidth={1040}>
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Model</th>
              <th className={cx(th, "text-right")}>Input / 1M</th>
              <th className={cx(th, "text-right")}>Output / 1M</th>
              <th className={th}>Currency</th>
              <th className={th}>Status</th>
              <th className={cx(th, "text-right")}>Calls</th>
              <th className={cx(th, "text-right")}>Tokens in / out</th>
              <th className={cx(th, "text-right")}>Cost so far</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <Row key={m.id} model={m} />
            ))}
          </tbody>
        </TableScroll>
      )}
    </Card>
  );
}
