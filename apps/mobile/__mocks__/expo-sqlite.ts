// Jest mock for expo-sqlite (03-ARCHITECTURE.md §3): an in-memory stand-in. Statements are not parsed; tests seed
// query results with __setRows(sql, rows) and read executed statements from runAsync.mock.calls.
const rowsBySql = new Map<string, Record<string, unknown>[]>();
const databases = new Map<string, MockDatabase>();

type MockDatabase = ReturnType<typeof createDatabase>;

function createDatabase(databaseName: string) {
  let lastInsertRowId = 0;
  return {
    databaseName,
    execAsync: jest.fn(async (_source: string) => {}),
    runAsync: jest.fn(async (_sql: string, ..._params: unknown[]) => ({
      lastInsertRowId: ++lastInsertRowId,
      changes: 1,
    })),
    getAllAsync: jest.fn(async (sql: string, ..._params: unknown[]) => rowsBySql.get(sql) ?? []),
    getFirstAsync: jest.fn(async (sql: string, ..._params: unknown[]) => rowsBySql.get(sql)?.[0] ?? null),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    closeAsync: jest.fn(async () => {
      databases.delete(databaseName);
    }),
  };
}

export const openDatabaseSync = jest.fn((databaseName: string) => {
  const db = databases.get(databaseName) ?? createDatabase(databaseName);
  databases.set(databaseName, db);
  return db;
});
export const openDatabaseAsync = jest.fn(async (databaseName: string) => openDatabaseSync(databaseName));

/** Test helper: the rows getAllAsync / getFirstAsync return for an exact SQL string. */
export const __setRows = (sql: string, rows: Record<string, unknown>[]) => rowsBySql.set(sql, rows);

export function __reset() {
  rowsBySql.clear();
  databases.clear();
  openDatabaseSync.mockClear();
  openDatabaseAsync.mockClear();
}
