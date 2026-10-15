// A real SQLite behind expo-sqlite's async API, for tests whose SQL has to run (the capture outbox): Node's built-in
// node:sqlite, one in-memory database per name. Use with
//   jest.mock("expo-sqlite", () => require("../../test-utils/sqlite-node"));
// jest.setup.ts calls __reset after every test, which drops every database.
type Param = string | number | null;
type Statement = {
  run(...params: Param[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  all(...params: Param[]): Record<string, unknown>[];
  get(...params: Param[]): Record<string, unknown> | undefined;
};
type NodeDatabase = { exec(sql: string): void; prepare(sql: string): Statement; close(): void };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite") as { DatabaseSync: new (path: string) => NodeDatabase };

const databases = new Map<string, NodeDatabase>();

/** Copies a row onto a plain object (node:sqlite rows have a null prototype, which toEqual tells apart). */
const plain = <T>(row: Record<string, unknown>) => ({ ...row }) as T;

function wrap(db: NodeDatabase) {
  return {
    execAsync: async (sql: string) => db.exec(sql),
    runAsync: async (sql: string, ...params: Param[]) => {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getAllAsync: async <T>(sql: string, ...params: Param[]) =>
      db
        .prepare(sql)
        .all(...params)
        .map((r) => plain<T>(r)),
    getFirstAsync: async <T>(sql: string, ...params: Param[]) => {
      const row = db.prepare(sql).get(...params);
      return row ? plain<T>(row) : null;
    },
    closeAsync: async () => db.close(),
  };
}

export const openDatabaseAsync = jest.fn(async (name: string) => {
  let db = databases.get(name);
  if (!db) {
    db = new DatabaseSync(":memory:");
    databases.set(name, db);
  }
  return wrap(db);
});

/** The raw database behind `name`, to seed or inspect rows directly. */
export const __database = (name: string) => databases.get(name);

export function __reset() {
  databases.forEach((db) => db.close());
  databases.clear();
  openDatabaseAsync.mockClear();
}
