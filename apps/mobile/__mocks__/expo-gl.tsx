// Jest mock for expo-gl (03-ARCHITECTURE.md §3): there is no GL in tests. GLView draws a plain view and never creates a
// context by itself, so a screen with one (Sign in's live week) keeps its still drawing and never loads three.js. A test
// that wants a context hands GLView one with __createContext(gl), and sees what was destroyed in destroyContextAsync.
import { createElement } from "react";
import { View, type ViewProps } from "react-native";

type Props = ViewProps & { onContextCreate?: (gl: unknown) => unknown; msaaSamples?: number };

let created: Props["onContextCreate"];

export function GLView({ onContextCreate, msaaSamples: _msaa, ...rest }: Props) {
  created = onContextCreate;
  return createElement(View, { testID: "gl-view", ...rest });
}
GLView.destroyContextAsync = jest.fn(async (_gl?: unknown) => true);
GLView.createContextAsync = jest.fn(async () => {
  throw new Error("No GL in tests");
});

/** Test helper: the last GLView drawn gets `gl` as its context, as the native view would hand it over. */
export const __createContext = (gl: unknown) => created?.(gl);

export const __reset = () => {
  created = undefined;
  GLView.destroyContextAsync.mockClear();
};
