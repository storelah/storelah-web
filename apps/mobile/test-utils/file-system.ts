// expo-file-system/legacy for tests: an in-memory file tree under file:///docs/ (paths only, no contents) and an
// uploadAsync spy. Use with
//   jest.mock("expo-file-system/legacy", () => require("../../test-utils/file-system"));
// and call __reset in afterEach.
export const documentDirectory = "file:///docs/";

const files = new Set<string>();

export enum FileSystemUploadType {
  BINARY_CONTENT = 0,
  MULTIPART = 1,
}
export enum FileSystemSessionType {
  BACKGROUND = 0,
  FOREGROUND = 1,
}

export const getInfoAsync = jest.fn(async (uri: string) => ({ exists: files.has(uri), uri }));
export const makeDirectoryAsync = jest.fn(async (_uri: string, _o?: { intermediates?: boolean }) => {});
export const moveAsync = jest.fn(async ({ from, to }: { from: string; to: string }) => {
  if (!files.delete(from)) throw new Error(`File '${from}' could not be moved.`);
  files.add(to);
});
/** Deletes a file, or every file under a folder (a uri ending in "/"). */
export const deleteAsync = jest.fn(async (uri: string, _o?: { idempotent?: boolean }) => {
  for (const f of [...files]) if (f === uri || (uri.endsWith("/") && f.startsWith(uri))) files.delete(f);
});
export const uploadAsync = jest.fn(
  async (
    _url: string,
    _uri: string,
    _o?: unknown,
  ): Promise<{ status: number; body: string; headers: Record<string, string> }> => ({
    status: 202,
    body: "{}",
    headers: {},
  }),
);

/** Test helper: puts a file at `uri`. */
export const __addFile = (uri: string) => void files.add(uri);
/** Test helper: every file there is, sorted. */
export const __files = () => [...files].sort();

export function __reset() {
  files.clear();
  [getInfoAsync, makeDirectoryAsync, moveAsync, deleteAsync, uploadAsync].forEach((fn) => fn.mockClear());
  uploadAsync.mockImplementation(async () => ({ status: 202, body: "{}", headers: {} }));
}
