import { requireAdminPage } from "@/lib/access";
import { modelsWithUsage } from "@/lib/usage/report";
import { ModelPrices } from "./ModelPrices";

export const dynamic = "force-dynamic";

/**
 * Admin > Models: every model the app calls, its price per million tokens and what it has cost so far. A model the
 * app called that was not in the catalogue appears here at zero, for an admin to price (pnpm models:seed fills in the known ones).
 */
export default async function AdminModelsPage() {
  await requireAdminPage();
  return <ModelPrices models={await modelsWithUsage()} />;
}
