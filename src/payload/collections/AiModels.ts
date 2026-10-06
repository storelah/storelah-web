import { ValidationError, type CollectionConfig } from "payload";
import { invalidateBuildModels } from "@/lib/ai/build-models";
import { BUILD_MODELS, isBuildModel } from "@/lib/ai/models";
import { invalidatePrices } from "@/lib/usage/queue";

/**
 * Every model the app may call, with its price per million billing units, so each logged call is costed when it is written
 * (src/lib/usage/queue.ts reads this table as payload.ai_models). Payload owns the table; the app may add a model it
 * meets for the first time (at zero price, for an admin to set here) but never changes a price.
 *
 * `unit` says what the prices are per: tokens for chat and decision models, seconds of audio sent for realtime
 * speech-to-text, characters for text-to-speech. A log row carries its own unit (the call site knows what it
 * measured) and is costed as units × price / 1M; this field is what the admin reads the price against, and the unit
 * a model added by the log starts with.
 *
 * `buildEnabled` says whether the app builder's model picker offers the model (src/lib/ai/build-models.ts). Only the
 * models the builder knows how to run (BUILD_MODELS in src/lib/ai/models.ts, which also holds their capabilities)
 * can be switched on; the list shows it as a checkbox that saves on click (BuildEnabledCell).
 */
export const AiModels: CollectionConfig = {
  slug: "ai-models",
  dbName: "ai_models",
  labels: { singular: "Model", plural: "Models & prices" },
  admin: {
    useAsTitle: "modelId",
    defaultColumns: ["modelId", "provider", "buildEnabled", "unit", "inputPricePerMTok", "outputPricePerMTok", "currency", "active"],
    description: "Prices per 1M units: tokens, seconds of audio sent (speech-to-text) or characters (text-to-speech). A call is costed with the price in force when it is logged; changing a price never rewrites past costs.",
  },
  // A price an admin saves applies to the next flush of the usage log, and a builder toggle to the next build request,
  // not after the caches expire.
  hooks: {
    beforeChange: [
      ({ data, originalDoc, req }) => {
        const modelId = data.modelId ?? originalDoc?.modelId;
        const on = data.buildEnabled ?? originalDoc?.buildEnabled;
        if (on && !isBuildModel(modelId)) {
          throw new ValidationError({
            collection: "ai-models",
            req,
            errors: [{ path: "buildEnabled", message: `${String(modelId)} cannot be shown in the app builder: it only offers the models it knows how to run (${BUILD_MODELS.map((m) => m.id).join(", ")}).` }],
          });
        }
        return data;
      },
    ],
    afterChange: [() => (invalidatePrices(), invalidateBuildModels())],
    afterDelete: [() => (invalidatePrices(), invalidateBuildModels())],
  },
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
      name: "unit",
      type: "select",
      required: true,
      defaultValue: "tokens",
      options: [
        { label: "Tokens", value: "tokens" },
        { label: "Seconds of audio", value: "seconds" },
        { label: "Characters", value: "chars" },
      ],
      admin: { description: "What the prices are per million of. Seconds and characters use the input price only." },
    },
    {
      type: "row",
      fields: [
        { name: "inputPricePerMTok", label: "Input price / 1M units", type: "number", required: true, defaultValue: 0, min: 0 },
        { name: "outputPricePerMTok", label: "Output price / 1M units", type: "number", required: true, defaultValue: 0, min: 0 },
        { name: "currency", type: "text", required: true, defaultValue: "USD", maxLength: 3 },
      ],
    },
    { name: "active", type: "checkbox", defaultValue: true },
    {
      name: "buildEnabled",
      label: "Show in app builder",
      type: "checkbox",
      defaultValue: false,
      admin: {
        description: "Shown in the app builder's model picker; turning it off hides it and refuses new builds with it. Only the models the builder knows how to run can be on.",
        // Shown on the edit page only for the models the builder can run; the list shows a dash for the rest.
        condition: (data) => isBuildModel(data?.modelId) || !!data?.buildEnabled,
        components: { Cell: "/payload/components/BuildEnabledCell#BuildEnabledCell" },
      },
    },
  ],
};
