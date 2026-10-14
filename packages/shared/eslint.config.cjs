// Same base as apps/mobile (eslint-config-expo, flat), formatting left to Prettier.
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const eslintConfigPrettier = require("eslint-config-prettier/flat");

module.exports = defineConfig([
  expoConfig,
  { ignores: ["node_modules/**"] },
  {
    files: ["src/**/*.ts"],
    rules: {
      // Shared code runs in Next, Node and Hermes: no React, Next, drizzle or Node built-ins.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react", "react-*", "next", "next/*", "drizzle-orm", "drizzle-orm/*"],
              message: "Shared code is pure TS.",
            },
            { group: ["node:*"], message: "Shared code runs on Hermes too: no Node built-ins." },
          ],
        },
      ],
    },
  },
  eslintConfigPrettier,
]);
