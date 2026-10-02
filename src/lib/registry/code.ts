/**
 * The "code" component: a view whose look is a small React file written by a model for one app.
 *
 * Data and drawing are kept apart. The model still declares `queries` in the same vocabulary as the
 * block view (src/lib/registry/custom.ts), and our server runs them (RLS, row limits). The `source`
 * only draws: it receives the query results as props and never fetches anything. It runs inside a
 * sandboxed iframe with no network (src/lib/view-frame.ts), so a broken or hostile file can only
 * break its own box.
 *
 * `source` is TSX. It is compiled here with sucrase, on design and again on every render (milliseconds,
 * cached), so stored views never depend on a compiled copy that could drift from the source.
 */
import { Type, type Static } from "@sinclair/typebox";
import { transform } from "sucrase";
import type { Field } from "@/lib/db/schema";
import { Query, lintQueries, queryFieldKeys } from "./custom";

const Key = Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]*$" });

export const CodeV1 = Type.Object(
  {
    collection: Key,
    /** Spans the full width of the page instead of one column. */
    wide: Type.Boolean(),
    queries: Type.Array(Query, { minItems: 1, maxItems: 8 }),
    /** One TSX file whose default export is the view. */
    source: Type.String({ minLength: 40, maxLength: 40_000 }),
  },
  { additionalProperties: false, description: "A view designed for one app: named queries plus a React file that draws their results." },
);

export type CodeConfig = Static<typeof CodeV1>;

/** The only modules a view may import. The sandbox runtime (src/view-runtime/runtime.tsx) provides exactly these. */
export const CODE_IMPORTS = ["react", "react/jsx-runtime", "motion/react", "@kit"] as const;

/**
 * Things a view has no reason to touch. The sandbox (no network, opaque origin) is the real boundary;
 * this list turns the obvious attempts into a readable error the model can fix, and makes obfuscated
 * ones (computed access on window) fail too.
 */
// (?<![.\w]) keeps row fields such as `row.location` or `row.top` from matching.
const BANNED: [RegExp, string][] = [
  [/(?<![.\w])fetch\s*\(|\b(XMLHttpRequest|WebSocket|EventSource|importScripts|sendBeacon)\b/, "network access"],
  [/(?<![.\w])eval\s*\(|\bnew\s+Function\b|(?<![.\w])Function\s*\(/, "eval or new Function"],
  [/(?<![.\w])(window|globalThis|self|document)\s*\[/, "computed access on window or document"],
  [/(?<![.\w])(parent|top|opener)\s*\.|\bwindow\.(parent|top|opener)\b/, "the parent page"],
  [/(?<![.\w])(location|history)\s*\.|\bwindow\.(open|location|history)\b/, "navigation"],
  [/\b(localStorage|sessionStorage|indexedDB)\b|\bdocument\.cookie\b/, "browser storage"],
  [/\bdangerouslySetInnerHTML\b|\.innerHTML\b|\.outerHTML\b/, "raw HTML"],
  [/\bpostMessage\b/, "postMessage"],
];

export type Compiled = { ok: true; js: string } | { ok: false; errors: string[] };

/** TSX -> a CommonJS body for the runtime's `require`, or readable errors for the model. */
export function compileView(source: string): Compiled {
  const errors: string[] = [];
  for (const [re, what] of BANNED) {
    const m = source.match(re);
    if (m) errors.push(`not allowed (${what}): "${m[0]}"`);
  }
  let js: string;
  try {
    js = transform(source, { transforms: ["typescript", "jsx", "imports"], jsxRuntime: "automatic", production: true }).code;
  } catch (e) {
    return { ok: false, errors: [...errors, `does not compile: ${(e as Error).message}`] };
  }
  const allowed = new Set<string>(CODE_IMPORTS);
  for (const [, quote, name] of js.matchAll(/\brequire\(\s*(['"`])?([^'"`)]*)\1?\s*\)/g)) {
    if (!quote) errors.push("require() must name a module literally");
    else if (!allowed.has(name)) errors.push(`cannot import "${name}"; only ${CODE_IMPORTS.filter((m) => m !== "react/jsx-runtime").join(", ")}`);
  }
  if (!/\bexports\.default\s*=/.test(js)) errors.push("the file must `export default` the view component");
  return errors.length ? { ok: false, errors } : { ok: true, js };
}

const cache = new Map<string, Compiled>();

/** compileView with a small memo, for the Overview, which compiles every coded view on each render. */
export function compileCached(source: string): Compiled {
  const hit = cache.get(source);
  if (hit) return hit;
  const out = compileView(source);
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  cache.set(source, out);
  return out;
}

/** Queries sound against the app's fields, and the source compiles within the allowlist. */
export function lintCode(cfg: CodeConfig, fields: Pick<Field, "key" | "type">[]): string[] {
  const errors = lintQueries(cfg.queries, fields);
  const compiled = compileView(cfg.source);
  if (!compiled.ok) errors.push(...compiled.errors.map((e) => `source: ${e}`));
  return errors;
}

/**
 * Every field key a coded view depends on: the ones its queries read, plus row fields the source
 * mentions by name (`row.amount`, `row["amount"]`), so removing a column removes the view instead
 * of leaving it to draw blanks.
 */
export function codeFieldKeys(cfg: CodeConfig, fieldKeys: string[]): Set<string> {
  const keys = queryFieldKeys(cfg.queries);
  for (const k of fieldKeys) if (new RegExp(`\\.${k}\\b|\\[\\s*['"\`]${k}['"\`]\\s*\\]`).test(cfg.source)) keys.add(k);
  return keys;
}
