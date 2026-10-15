// Jest mock for expo-sqlite/kv-store (03-ARCHITECTURE.md §3): a Map-backed Storage with the sync and async API.
const store = new Map<string, string>();

const Storage = {
  getItem: jest.fn(async (key: string) => store.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  removeItem: jest.fn(async (key: string) => store.delete(key)),
  getItemSync: jest.fn((key: string) => store.get(key) ?? null),
  setItemSync: jest.fn((key: string, value: string) => {
    store.set(key, value);
  }),
  removeItemSync: jest.fn((key: string) => store.delete(key)),
  clear: jest.fn(async () => {
    store.clear();
    return true;
  }),
};

export function __reset() {
  store.clear();
  Object.values(Storage).forEach((fn) => fn.mockClear());
}

export { Storage, Storage as AsyncStorage };
export default Storage;
