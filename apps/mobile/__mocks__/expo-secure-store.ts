// Jest mock for expo-secure-store (03-ARCHITECTURE.md §3): a Map-backed keychain.
const store = new Map<string, string>();

export const AFTER_FIRST_UNLOCK = 0;
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const WHEN_UNLOCKED = 5;
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6;

export const getItem = jest.fn((key: string) => store.get(key) ?? null);
export const setItem = jest.fn((key: string, value: string) => {
  store.set(key, value);
});
export const getItemAsync = jest.fn(async (key: string) => store.get(key) ?? null);
export const setItemAsync = jest.fn(async (key: string, value: string) => {
  store.set(key, value);
});
export const deleteItemAsync = jest.fn(async (key: string) => {
  store.delete(key);
});
export const isAvailableAsync = jest.fn(async () => true);

export function __reset() {
  store.clear();
  [getItem, setItem, getItemAsync, setItemAsync, deleteItemAsync, isAvailableAsync].forEach((fn) => fn.mockClear());
}
