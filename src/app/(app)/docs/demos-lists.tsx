/**
 * Docs demos for the list components (upcoming, kanban, filter chips), drawn by the real renderers from sample data
 * shaped exactly like their loaders' results. The filter chips run on local state: they never touch the URL.
 * Each export lists one docs entry's examples; page.tsx hands them to a VariantCarousel, which shows one at a time.
 */
import type { CollectionWithFields } from "@/lib/apps";
import type { Field, FieldOptions } from "@/lib/db/schema";
import { addLocalDays } from "@/lib/format";
import type { RowGroup } from "@/lib/records";
import { LocalFilterChips } from "@/components/renderer/FilterChips";
import { KanbanComponent } from "@/components/renderer/KanbanComponent";
import { UpcomingComponent, type UpcomingItem } from "@/components/renderer/UpcomingComponent";
import { cardFill } from "@/components/renderer/color-card";
import { colorSlide, palette, type PaletteName } from "./palettes";
import type { DocVariant } from "./VariantCarousel";

const CREATED = new Date("2026-10-01T00:00:00Z");

function collection(key: string, label: string, dateFieldKey: string, fields: [string, string, Field["type"], FieldOptions?][]): CollectionWithFields {
  const id = `demo-${key}`;
  return {
    id,
    tenantId: "demo",
    appId: "demo",
    key,
    label,
    description: "",
    dateFieldKey,
    position: 0,
    writePolicy: "open",
    schemaLocked: false,
    signedFieldKey: null,
    createdAt: CREATED,
    fields: fields.map(([fkey, flabel, type, options = {}], position) => ({
      id: `${id}-${fkey}`,
      tenantId: "demo",
      collectionId: id,
      key: fkey,
      label: flabel,
      type,
      required: false,
      options,
      description: "",
      position,
    })),
  };
}

const BILLS = collection("bills", "Bills", "due", [
  ["payee", "Payee", "text"],
  ["amount", "Amount", "currency", { currency: "MYR" }],
  [
    "status",
    "Status",
    "select",
    {
      choices: [
        { value: "unpaid", label: "Unpaid" },
        { value: "paid", label: "Paid" },
      ],
    },
  ],
  ["due", "Due", "date"],
]);

const STAGES = [
  { value: "lead", label: "Lead" },
  { value: "qualified", label: "Qualified" },
  { value: "proposal", label: "Proposal" },
  { value: "won", label: "Won" },
];

const DEALS = collection("deals", "Deals", "close", [
  ["name", "Deal", "text"],
  ["client", "Client", "text"],
  ["value", "Value", "currency", { currency: "MYR" }],
  ["stage", "Stage", "select", { choices: STAGES }],
  ["close", "Close date", "date"],
]);

const field = (c: CollectionWithFields, key: string) => c.fields.find((f) => f.key === key);

/** Bills from five days late to three weeks out, relative to today so the labels always read naturally. */
function upcomingRows(today: string): UpcomingItem[] {
  const rows: [string, number, number][] = [
    ["TNB electricity", 126.4, -5],
    ["Unifi fibre", 139, -1],
    ["Netflix", 55, 0],
    ["Car insurance", 1840, 1],
    ["Condo maintenance", 280, 4],
    ["Spotify family", 26.9, 12],
  ];
  return rows.map(([payee, amount, offset], i) => ({
    id: `demo-bill-${i}`,
    title: payee,
    subtitle: amount,
    date: addLocalDays(today, offset),
    time: null,
    status: "unpaid",
    overdue: offset < 0,
    total: rows.length,
  }));
}

/** The fill of a colour slide (`card: "color"`) in a palette, as its view works it out (src/components/renderer/views/upcoming.tsx); none for the plain example. */
const fillOf = (look?: PaletteName) => (look ? cardFill("color", palette(look)) : undefined);

export function upcomingVariants(today: string): DocVariant[] {
  const bills = (look?: PaletteName) => (
    <UpcomingComponent
      title="Bills due"
      today={today}
      rows={upcomingRows(today)}
      titleField={field(BILLS, "payee")}
      subtitleField={field(BILLS, "amount")}
      statusField={field(BILLS, "status")}
      allDone
      fill={fillOf(look)}
    />
  );
  return [
    { name: "Due soon", node: bills() },
    { name: colorSlide("Due soon", "red"), node: bills("red") },
    { name: colorSlide("Due soon", "blue"), node: bills("blue") },
  ];
}

const DEAL_ROWS: Record<string, [string, string, number, string][]> = {
  lead: [
    ["Office fit-out", "Kopi Kita", 18000, "2026-11-20"],
    ["Website refresh", "Batik Lane", 6500, "2026-11-05"],
  ],
  qualified: [["Annual retainer", "Teh Tarik Co", 42000, "2026-10-30"]],
  proposal: [
    ["POS rollout", "Mamak Express", 27500, "2026-10-18"],
    ["Brand shoot", "Sambal & Co", 4800, "2026-10-15"],
  ],
  won: [],
};

const DEAL_GROUPS: RowGroup[] = STAGES.map((s) => {
  const rows = DEAL_ROWS[s.value];
  return {
    value: s.value,
    label: s.label,
    count: s.value === "lead" ? 7 : rows.length,
    rows: rows.map(([name, client, value, close], i) => ({ id: `demo-${s.value}-${i}`, seq: i + 1, data: { name, client, value, stage: s.value, close } })),
  };
});

const DEAL_SUMS = { lead: 61200, qualified: 42000, proposal: 32300, won: 0 };

export function kanbanVariants(): DocVariant[] {
  const pipeline = (look?: PaletteName) => (
    <KanbanComponent
      title="Pipeline"
      groups={DEAL_GROUPS}
      sums={DEAL_SUMS}
      titleField={field(DEALS, "name")}
      subtitleField={field(DEALS, "client")}
      amountField={field(DEALS, "value")}
      dateField={field(DEALS, "close")}
      sumField={field(DEALS, "value")}
      fill={fillOf(look)}
    />
  );
  return [
    { name: "Pipeline", wide: true, node: pipeline() },
    { name: colorSlide("Pipeline", "purple"), wide: true, node: pipeline("purple") },
    { name: colorSlide("Pipeline", "green"), wide: true, node: pipeline("green") },
  ];
}

export function filterChipsVariants(): DocVariant[] {
  return [
    {
      name: "Choices with counts",
      node: (
        <LocalFilterChips
        title="Category"
        choices={[
          { value: "food", label: "Food" },
          { value: "transport", label: "Transport" },
          { value: "bills", label: "Bills" },
          { value: "fun", label: "Fun" },
          { value: "shopping", label: "Shopping" },
        ]}
        counts={{ food: 42, transport: 18, bills: 6, fun: 9, shopping: 11 }}
        initial={["food"]}
        />
      ),
    },
  ];
}
