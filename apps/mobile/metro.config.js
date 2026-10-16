// Default Expo Metro config: it detects the pnpm workspace (watchFolders, node_modules paths) on its own.
// Add overrides only if `expo export` proves one is needed (03-ARCHITECTURE.md, R5).
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// TypeBox's ESM build declares a top-level `var Object` (type/object/object.mjs). Once Babel turns that module into
// CommonJS, its `Object.defineProperty(exports, "__esModule", …)` header reads the hoisted, still undefined `var`, and
// every module that imports TypeBox throws "Cannot read property 'defineProperty' of undefined" on device (the export
// bundle only parses, so `expo export` never sees it). Its CommonJS build assigns `exports.Object` instead: resolve
// TypeBox through the "require" condition even from an `import`.
const TYPEBOX = /^@sinclair\/typebox(\/|$)/;
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const ctx = TYPEBOX.test(moduleName) ? { ...context, isESMImport: false } : context;
  return upstream ? upstream(ctx, moduleName, platform) : ctx.resolveRequest(ctx, moduleName, platform);
};

module.exports = config;
