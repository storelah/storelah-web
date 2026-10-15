// expo-file-system/legacy for tests: an in-memory file tree under file:///docs/ and file:///caches/ (paths only, no
// contents) and an uploadAsync spy that, as iOS does for a multipart upload, leaves a copy of the file in
// Caches/uploads/. Use with
//   jest.mock("expo-file-system/legacy", () => require("../../test-utils/file-system"));
// and call __reset in afterEach.
const DOCS = "file:///docs/";
export let documentDirectory: string | null = DOCS;
export const cacheDirectory = "file:///caches/";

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
type UploadResult = { status: number; body: string; headers: Record<string, string> };
const uploaded = async (
  _url: string,
  uri: string,
  o?: { uploadType?: FileSystemUploadType },
): Promise<UploadResult> => {
  if (o?.uploadType === FileSystemUploadType.MULTIPART) files.add(`${cacheDirectory}uploads/${uri.split("/").pop()}`);
  return { status: 202, body: "{}", headers: {} };
};
export const uploadAsync = jest.fn(uploaded);

/** Test helper: puts a file at `uri`. */
export const __addFile = (uri: string) => void files.add(uri);
/** Test helper: the app's Documents folder is now `dir` (iOS moves the container on an update or a restore). */
export const __moveDocuments = (dir: string) => {
  for (const f of [...files]) {
    if (f.startsWith(documentDirectory ?? DOCS)) {
      files.delete(f);
      files.add(`${dir}${f.slice((documentDirectory ?? DOCS).length)}`);
    }
  }
  documentDirectory = dir;
};
/** Test helper: every file there is, sorted. */
export const __files = () => [...files].sort();

export function __reset() {
  files.clear();
  documentDirectory = DOCS;
  [getInfoAsync, makeDirectoryAsync, moveAsync, deleteAsync, uploadAsync].forEach((fn) => fn.mockClear());
  uploadAsync.mockImplementation(uploaded);
}
