// Default Expo Metro config: it detects the pnpm workspace (watchFolders, node_modules paths) on its own.
// Add overrides only if `expo export` proves one is needed (03-ARCHITECTURE.md, R5).
const { getDefaultConfig } = require("expo/metro-config");

module.exports = getDefaultConfig(__dirname);
