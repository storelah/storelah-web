// Jest mock for expo-haptics (03-ARCHITECTURE.md §3): the enums and the three calls, counted per kind.
export enum ImpactFeedbackStyle {
  Light = "light",
  Medium = "medium",
  Heavy = "heavy",
  Soft = "soft",
  Rigid = "rigid",
}

export enum NotificationFeedbackType {
  Success = "success",
  Warning = "warning",
  Error = "error",
}

const counts = new Map<string, number>();
const bump = (kind: string) => counts.set(kind, (counts.get(kind) ?? 0) + 1);

export const impactAsync = jest.fn(async (style: ImpactFeedbackStyle = ImpactFeedbackStyle.Medium) => {
  bump(`impact:${style}`);
});
export const notificationAsync = jest.fn(async (type: NotificationFeedbackType = NotificationFeedbackType.Success) => {
  bump(`notification:${type}`);
});
export const selectionAsync = jest.fn(async () => {
  bump("selection");
});

/** Test helper: how often a kind fired, e.g. __count("impact:light") or __count("selection"). */
export const __count = (kind: string) => counts.get(kind) ?? 0;

export function __reset() {
  counts.clear();
  [impactAsync, notificationAsync, selectionAsync].forEach((fn) => fn.mockClear());
}
