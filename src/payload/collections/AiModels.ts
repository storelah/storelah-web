import type { CollectionConfig } from "payload";
import { invalidatePrices } from "@/lib/usage/queue";

/**
 * Every model the app may call, with its price per million tokens, so each logged call is costed when it is written
 * (src/lib/usage/queue.ts reads this table as payload.ai_models). Payload owns the table; the app may add a model it
 * meets for the first time (at zero price, for an admin to set here) but never changes a price.
 */
export const AiModels: CollectionConfig = {
  slug: "ai-models",
  dbName: "ai_models",
  labels: { singular: "Model", plural: "Models & prices" },
  admin: {
    useAsTitle: "modelId",
    defaultColumns: ["modelId", "provider", "inputPricePerMTok", "outputPricePerMTok", "currency", "active"],
    description: "Prices per 1M tokens. A call is costed with the price in force when it is logged; changing a price never rewrites past costs.",
  },
  // A price an admin saves applies to the next flush of the usage log, not after the 60 s cache.
  hooks: { afterChange: [() => invalidatePrices()], afterDelete: [() => invalidatePrices()] },
  access: {
    read: ({ req }) => !!req.user,
    create: ({ req }) => !!req.user,
    update: ({ req }) => !!req.user,
    delete: ({ req }) => !!req.user,
  },
  fields: [
    { name: "modelId", label: "Model id", type: "text", required: true, unique: true, index: true, admin: { description: "As sent to the provider, e.g. qwen3.8-max." } },
    { name: "provider", type: "text", required: true, defaultValue: "dashscope" },
    { name: "label", type: "text" },
    {
      type: "row",
      fields: [
        { name: "inputPricePerMTok", label: "Input price / 1M tokens", type: "number", required: true, defaultValue: 0, min: 0 },
        { name: "outputPricePerMTok", label: "Output price / 1M tokens", type: "number", required: true, defaultValue: 0, min: 0 },
        { name: "currency", type: "text", required: true, defaultValue: "USD", maxLength: 3 },
      ],
    },
    { name: "active", type: "checkbox", defaultValue: true },
  ],
};
