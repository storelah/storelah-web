// A saved capture set down in Home's list (`poc.html` v70 micSetDown): the floating card (JobCardStack) asks for its
// row, Home's list draws it at its top, hidden, for the card to measure ("set"); the card travels down into it and the
// row shows ("shown"), with its tick, while the card goes. The row then rests, crumples into the app's name (BinFlight)
// and leaves with the card. Rows register their view here so the card can find where it is going; nothing subscribes
// to the views, only to the steps.
import type { View } from "react-native";
import { create } from "zustand";

export type LandingStep = "set" | "shown";

type Landing = {
  /** By card key: the cards being set down, and how far. */
  rows: Readonly<Record<string, LandingStep>>;
  set: (key: string) => void;
  show: (key: string) => void;
  /** The card left (binned, dismissed) or could not be set down after all. */
  clear: (key: string) => void;
};

export const useLanding = create<Landing>()((set, get) => ({
  rows: {},
  set: (key) => {
    if (!get().rows[key]) set({ rows: { ...get().rows, [key]: "set" } });
  },
  /** Only a card being set down (one cleared or dismissed meanwhile stays gone). */
  show: (key) => {
    if (get().rows[key] === "set") set({ rows: { ...get().rows, [key]: "shown" } });
  },
  clear: (key) => {
    const { [key]: gone, ...rest } = get().rows;
    if (gone) set({ rows: rest });
    views.delete(key);
  },
}));

const views = new Map<string, View>();

/** The row of a card being set down, registered by the list as it draws it (null as it goes). */
export function setLandingRow(key: string, view: View | null): void {
  if (view) views.set(key, view);
  else views.delete(key);
}

/** How long a card waits for its row to be drawn before it goes its usual way instead (into its app). */
export const ROW_WAIT_MS = 400;

/** Resolves with the row once the list has drawn it, or null after ROW_WAIT_MS. */
export function landingRow(key: string): Promise<View | null> {
  const now = views.get(key);
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const started = Date.now();
    const look = () => {
      const view = views.get(key);
      if (view || Date.now() - started >= ROW_WAIT_MS || !useLanding.getState().rows[key]) return resolve(view ?? null);
      setTimeout(look, 16);
    };
    setTimeout(look, 16);
  });
}
