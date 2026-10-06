import { NextResponse } from "next/server";
import { conversationsCsv, exportRows, jsonRows, latencyCsv, latencyRows, usersCsv } from "@/admin-panel/costs/export";
import { guardAdminApi } from "@/lib/access";
import { isPeriod } from "@/lib/usage/report";

/**
 * GET ?period=today|7d|30d|all&kind=conversations|users|latency&format=csv|json[&user=<id>] -> the Costs dashboard's figures
 * for that period as a download (admins only). `user` narrows conversations to one user, as the dashboard's filter does.
 * Latency rows carry their distribution: `hist` (JSON) or the le_100ms … gt_10000ms count columns (CSV).
 */
export async function GET(req: Request) {
  const denied = await guardAdminApi();
  if (denied) return denied;

  const q = new URL(req.url).searchParams;
  const period = q.get("period") ?? "7d";
  const kind = q.get("kind") ?? "conversations";
  const format = q.get("format") ?? "csv";
  if (!isPeriod(period)) return NextResponse.json({ error: "period must be today, 7d, 30d or all." }, { status: 400 });
  if (kind !== "conversations" && kind !== "users" && kind !== "latency") return NextResponse.json({ error: "kind must be conversations, users or latency." }, { status: 400 });
  if (format !== "csv" && format !== "json") return NextResponse.json({ error: "format must be csv or json." }, { status: 400 });
  const userId = q.get("user") || undefined;

  let body: string;
  try {
    if (kind === "latency") {
      const rows = await latencyRows(period);
      body = format === "csv" ? latencyCsv(rows) : JSON.stringify({ period, kind, rows }, null, 2);
    } else if (kind === "users") {
      const rows = await exportRows("users", period);
      body = format === "csv" ? usersCsv(rows) : JSON.stringify({ period, kind, rows: jsonRows(rows) }, null, 2);
    } else {
      const rows = await exportRows("conversations", period, userId);
      body = format === "csv" ? conversationsCsv(rows) : JSON.stringify({ period, kind, userId: userId ?? null, rows: jsonRows(rows) }, null, 2);
    }
  } catch (e) {
    console.error("[admin/costs/export] failed", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Export failed." }, { status: 500 });
  }

  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
  return new NextResponse(body, {
    headers: {
      "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="costs-${kind}-${period}-${day}.${format}"`,
      "cache-control": "no-store",
    },
  });
}
