/** Lists the newest runs (root runs and their child spans) in both LangSmith projects. Usage: pnpm trace:runs */
import "dotenv/config";
import { Client } from "langsmith";
import { PROJECTS } from "@/lib/ai/tracing";

type Run = { name: string; run_type: string; status: string; parent_run_id?: string; start_time?: string; end_time?: string; error?: string };

async function main() {
  const client = new Client();
  for (const project of Object.values(PROJECTS)) {
    console.log(`== ${project}`);
    const runs: Run[] = [];
    for await (const run of client.listRuns({ projectName: project, limit: 14 })) runs.push(run as Run);
    for (const r of runs) {
      const ms = r.start_time && r.end_time ? Math.round(new Date(r.end_time).getTime() - new Date(r.start_time).getTime()) : "?";
      console.log(`${r.parent_run_id ? "   └ " : ""}${r.name} [${r.run_type}] ${r.status} ${ms} ms${r.error ? ` ERROR ${r.error.slice(0, 80)}` : ""}`);
    }
  }
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
