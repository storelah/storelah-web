// console is not in the ES libs either, but every runtime the shared code runs on has it (browsers, Node, Hermes), and
// each app's own types declare it. As for TextEncoder (text-encoding.d.ts), the package's own type-check gets only the
// part it uses; test/tsconfig.json leaves this out, since it uses Node's.
declare const console: {
  error(...data: unknown[]): void;
};
