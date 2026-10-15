// Globals the AI SDK (build chat streaming) expects and Hermes lacks. Installed once, before the router loads.
import structuredClone from "@ungap/structured-clone";
import { Platform } from "react-native";

if (Platform.OS !== "web") {
  if (!("structuredClone" in globalThis)) {
    (globalThis as { structuredClone?: unknown }).structuredClone = structuredClone;
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TextEncoderStream, TextDecoderStream } = require("@stardazed/streams-text-encoding");
  const g = globalThis as { TextEncoderStream?: unknown; TextDecoderStream?: unknown };
  g.TextEncoderStream ??= TextEncoderStream;
  g.TextDecoderStream ??= TextDecoderStream;
}
