// Metro resolves required assets to a numeric module id. expo-env.d.ts declares these too, but it is gitignored, so
// tsc in CI cannot rely on it.
declare module "*.webp" {
  const source: number;
  export default source;
}

declare module "*.ttf" {
  const source: number;
  export default source;
}

declare module "*.png" {
  const source: number;
  export default source;
}
