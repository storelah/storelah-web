// Every native module listed in 03-ARCHITECTURE.md §3 resolves to its hand-written mock under __mocks__/.
import * as AppleAuthentication from "expo-apple-authentication";
import * as Audio from "expo-audio";
import * as Haptics from "expo-haptics";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import Storage from "expo-sqlite/kv-store";
import * as LiveKit from "@livekit/react-native";
import * as Skia from "@shopify/react-native-skia";

type Mocked = { __reset?: () => void };
const resetOf = (mod: unknown) => (mod as Mocked).__reset;

describe("native module mocks", () => {
  it.each([
    ["expo-audio", Audio, Audio.useAudioRecorder],
    ["expo-sqlite", SQLite, SQLite.openDatabaseSync],
    ["expo-sqlite/kv-store", require("expo-sqlite/kv-store"), Storage.getItemSync],
    ["expo-secure-store", SecureStore, SecureStore.getItemAsync],
    ["expo-haptics", Haptics, Haptics.impactAsync],
    ["expo-apple-authentication", AppleAuthentication, AppleAuthentication.signInAsync],
    ["@livekit/react-native", LiveKit, LiveKit.registerGlobals],
    ["@shopify/react-native-skia", Skia, Skia.useFont],
  ])("%s is the mock", (_name, mod, fn) => {
    expect(typeof resetOf(mod)).toBe("function");
    expect(jest.isMockFunction(fn)).toBe(true);
  });

  it("keeps secure-store and kv-store state in memory until reset", async () => {
    await SecureStore.setItemAsync("token", "abc");
    expect(SecureStore.getItem("token")).toBe("abc");
    Storage.setItemSync("k", "v");
    expect(await Storage.getItem("k")).toBe("v");
    resetOf(SecureStore)?.();
    resetOf(require("expo-sqlite/kv-store"))?.();
    expect(await SecureStore.getItemAsync("token")).toBeNull();
    expect(Storage.getItemSync("k")).toBeNull();
  });

  it("serves seeded rows from the sqlite mock", async () => {
    (SQLite as unknown as { __setRows: (sql: string, rows: object[]) => void }).__setRows("SELECT 1", [{ one: 1 }]);
    const db = SQLite.openDatabaseSync("outbox.db");
    expect(await db.getFirstAsync("SELECT 1")).toEqual({ one: 1 });
    expect(SQLite.openDatabaseSync("outbox.db")).toBe(db);
  });

  it("records a voice note without a microphone", async () => {
    const recorder = Audio.useAudioRecorder(Audio.RecordingPresets.HIGH_QUALITY);
    await recorder.prepareToRecordAsync();
    recorder.record();
    await recorder.stop();
    expect(recorder.uri).toBe("file:///mock/recording.m4a");
    expect((await Audio.requestRecordingPermissionsAsync()).granted).toBe(true);
  });

  it("builds Skia paths and has no font", () => {
    const path = Skia.Skia.Path.Make();
    path.moveTo(0, 0);
    expect(jest.isMockFunction(path.moveTo)).toBe(true);
    expect(Skia.useFont(null, 12)).toBeNull();
  });
});
