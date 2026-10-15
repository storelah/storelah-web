// TextEncoder is not in the ES libs, but every runtime the shared code runs on has it (browsers, Node, Hermes), and
// each app's own types declare it. The package's own type-check (no DOM, no Node) gets this minimal shape instead;
// test/tsconfig.json leaves it out, since it uses Node's.
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
