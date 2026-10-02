/** Calls Jev once with a sample entry and prints the route, the answers and their distributions. No database needed. */
import "dotenv/config";
import { env } from "@/lib/env";
import { askJev } from "@/lib/ai/jev";

async function main() {
  const cfg = env.jev();
  if (!cfg) throw new Error("No Jev route: set TYPESAFE_AI_API_KEY or AI_GATEWAY_API_KEY");
  console.log(`route ${cfg.route}, model ${cfg.model}`);
  const res = await askJev(process.argv[2] ?? "nasi lemak, five ringgit, cash", {
    app: {
      type: "choice",
      instructions: "Which app should this spoken or typed entry go to?",
      criteria: {
        a0: { what: "Spending: daily expenses with category and payment method", tables: ["Expenses (money spent on food, transport, shopping, bills)"] },
        a1: { what: "Gym log: exercises, weights, sets and reps", tables: ["Workouts (one exercise set per row)"] },
        none_of_these: { what: "The entry belongs to none of these apps, or is not a data entry at all." },
      },
    },
    "label:c0:payment": {
      type: "choice",
      instructions: 'If this entry is an "Expenses" entry, what is its Payment method?',
      criteria: { cash: "Cash", card: "Debit or credit card", ewallet: "Touch n Go, GrabPay, DuitNow", not_mentioned: "The entry gives no information about this." },
    },
  });
  console.log(`answered by ${res.model} in ${res.ms} ms`);
  for (const [k, a] of Object.entries(res.answers)) {
    const sum = Object.values(a.probabilities).reduce((x, y) => x + y, 0);
    console.log(`${k}: ${a.choice} (confidence ${a.confidence.toFixed(2)}, distribution sums to ${sum.toFixed(2)})`, a.probabilities);
  }
}
main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
