/** A hand-written blueprint: what the generator is expected to produce for a spending tracker. */
import type { Blueprint } from "@/lib/ai/blueprint";

export const SAMPLE_SPENDING: Blueprint = {
  app: { name: "Spending", slug: "spending", description: "Daily expenses with category, payment method and a monthly total." },
  collections: [
    {
      key: "expenses",
      label: "Expenses",
      description: "Money spent on anything: food, drinks, transport, shopping, bills, entertainment.",
      fields: [
        { key: "item", label: "Item", type: "text", required: true, description: "What was bought, in the words spoken (e.g. nasi lemak, Grab to KLCC).", options: {} },
        { key: "amount", label: "Amount", type: "currency", required: true, description: "Amount paid in ringgit as a plain number.", options: { currency: "MYR" } },
        {
          key: "category",
          label: "Category",
          type: "select",
          required: true,
          description: "Kind of spending.",
          options: {
            choices: [
              { value: "food", label: "Food & drink", description: "Meals, snacks, drinks, groceries, mamak, kopi" },
              { value: "transport", label: "Transport", description: "Grab, taxi, petrol, parking, tolls, LRT, bus" },
              { value: "shopping", label: "Shopping", description: "Clothes, gadgets, online orders (Shopee, Lazada)" },
              { value: "bills", label: "Bills & utilities", description: "TNB, water, phone, internet, rent, subscriptions" },
              { value: "entertainment", label: "Entertainment", description: "Movies, games, outings" },
              { value: "other", label: "Other", description: "Anything that fits none of the above" },
            ],
          },
        },
        {
          key: "payment",
          label: "Payment method",
          type: "select",
          required: false,
          description: "How it was paid.",
          options: {
            choices: [
              { value: "cash", label: "Cash" },
              { value: "card", label: "Card", description: "Debit or credit card" },
              { value: "ewallet", label: "E-wallet", description: "Touch 'n Go, GrabPay, DuitNow, Boost" },
            ],
          },
        },
        { key: "date", label: "Date", type: "date", required: true, description: "Day of the purchase; today unless another day is mentioned.", options: { defaultNow: true } },
      ],
    },
  ],
  components: [
    { type: "summary_card", version: 1, title: "Spent this month", config: { collection: "expenses", label: "Spent", aggregate: "sum", field: "amount", period: "month" } },
    { type: "summary_card", version: 1, title: "Spent today", config: { collection: "expenses", label: "Today", aggregate: "sum", field: "amount", period: "today" } },
    { type: "summary_card", version: 1, title: "Entries", config: { collection: "expenses", label: "Entries", aggregate: "count", period: "all" } },
    { type: "form", version: 1, title: "Add an expense", config: { collection: "expenses", submitLabel: "Add expense" } },
    { type: "chart", version: 1, title: "Spending by category", config: { collection: "expenses", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } } },
    { type: "chart", version: 1, title: "Spending per day", config: { collection: "expenses", kind: "bar", x: { field: "date", bucket: "day" }, y: { aggregate: "sum", field: "amount" } } },
    { type: "table", version: 1, title: "Recent expenses", config: { collection: "expenses", columns: ["date", "item", "amount", "category", "payment"], sort: { field: "date", direction: "desc" }, limit: 50 } },
  ],
};
