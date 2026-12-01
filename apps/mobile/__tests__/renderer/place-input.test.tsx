import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Location from "expo-location";
import { StyleSheet } from "react-native";

import { FieldValueInput } from "@/features/capture/held/EntryFields";
import { FieldInput } from "@/renderer/FieldInput";
import { setAppearance } from "@/ui/appearance";
import { COLORS, THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const loc = Location as unknown as { __set: (s: Record<string, unknown>) => void; __reset: () => void };
const FIRST = {
  coords: { latitude: 3.1789, longitude: 101.7036, accuracy: 10 },
  addresses: [{ name: "Taman Tasik Titiwangsa", city: "Kuala Lumpur" }],
};
const SECOND = {
  coords: { latitude: 3.1554, longitude: 101.7145, accuracy: 10 },
  addresses: [{ name: "KLCC Park", city: "Kuala Lumpur" }],
};
const field = { key: "where", label: "Where", type: "location" as const, options: {} };

beforeEach(() => {
  loc.__reset();
  loc.__set({ status: "granted" });
});

describe("Use current location, tapped twice at two places", () => {
  it("the form takes the second place's words, not the first's", async () => {
    const onChange = jest.fn();
    render(<FieldInput field={field} onChange={onChange} today="2026-10-19" testID="where" />);
    loc.__set(FIRST);
    await act(async () => fireEvent.press(screen.getByTestId("where-locate")));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        "where",
        expect.objectContaining({ label: "Taman Tasik Titiwangsa, Kuala Lumpur" }),
      ),
    );
    loc.__set(SECOND);
    await act(async () => fireEvent.press(screen.getByTestId("where-locate")));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        "where",
        expect.objectContaining({ label: "KLCC Park, Kuala Lumpur", lat: 3.1554 }),
      ),
    );
  });

  it("words typed before the first tap name the place", async () => {
    const onChange = jest.fn();
    render(<FieldInput field={field} onChange={onChange} today="2026-10-19" testID="where" />);
    fireEvent.changeText(screen.getByTestId("where"), "My usual loop");
    loc.__set(FIRST);
    await act(async () => fireEvent.press(screen.getByTestId("where-locate")));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        "where",
        expect.objectContaining({ label: "My usual loop", lat: 3.1789 }),
      ),
    );
  });

  it("a held entry's value takes the second place's words too", async () => {
    let value: unknown = null;
    const onChange = jest.fn((v: unknown) => {
      value = v;
    });
    const { rerender } = render(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    loc.__set(FIRST);
    await act(async () => fireEvent.press(screen.getByTestId("held-locate")));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    rerender(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    loc.__set(SECOND);
    await act(async () => fireEvent.press(screen.getByTestId("held-locate")));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(value).toMatchObject({ label: "KLCC Park, Kuala Lumpur", lat: 3.1554 });
  });
});

describe("a place with no name", () => {
  it("shows an empty box saying it is the current location, never the coordinates", async () => {
    const onChange = jest.fn();
    render(<FieldInput field={field} onChange={onChange} today="2026-10-19" testID="where" />);
    loc.__set({ ...FIRST, addresses: [] }); // the geocoder knows no name
    await act(async () => fireEvent.press(screen.getByTestId("where-locate")));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        "where",
        expect.objectContaining({ lat: 3.1789, label: "3.17890, 101.70360" }),
      ),
    );
    expect(screen.queryByDisplayValue(/3\.17890/)).toBeNull();
    expect(screen.getByPlaceholderText("Current location (add a name)")).toBeTruthy();
  });

  it("keeps words typed before the tap as the person's own (said)", async () => {
    const onChange = jest.fn();
    render(<FieldInput field={field} onChange={onChange} today="2026-10-19" testID="where" />);
    fireEvent.changeText(screen.getByTestId("where"), "My usual loop");
    loc.__set(FIRST);
    await act(async () => fireEvent.press(screen.getByTestId("where-locate")));
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith(
        "where",
        expect.objectContaining({ label: "My usual loop", said: true }),
      ),
    );
  });
});

describe("a held entry's place with no name", () => {
  it("never seeds the coordinates as editable text, and can be cleared", async () => {
    let value: unknown = null;
    const onChange = jest.fn((v: unknown) => {
      value = v;
    });
    const { rerender } = render(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    loc.__set({ ...FIRST, addresses: [] }); // the geocoder knows no name
    await act(async () => fireEvent.press(screen.getByTestId("held-locate")));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(value).toMatchObject({ lat: 3.1789, label: "3.17890, 101.70360" });
    rerender(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    expect(screen.queryByDisplayValue(/3\.17890/)).toBeNull();
    expect(screen.getByPlaceholderText("Current location (add a name)")).toBeTruthy();
    // Typing a name gives words of the person's own, never numbers with words appended.
    fireEvent.changeText(screen.getByTestId("held-input"), "Gym");
    expect(onChange).toHaveBeenLastCalledWith("Gym");
    rerender(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    // Emptied, then the nameless place again (typed words would have named it), then cleared.
    fireEvent.changeText(screen.getByTestId("held-input"), "");
    rerender(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    await act(async () => fireEvent.press(screen.getByTestId("held-locate")));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(4));
    rerender(<FieldValueInput field={field} value={value} onChange={onChange} testID="held" />);
    await act(async () => fireEvent.press(screen.getByTestId("held-locate-clear")));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("FieldInput in each scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws its box, placeholder and keyboard in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    const note = { key: "note", label: "Note", type: "text" as const, options: {} };
    render(
      <ThemeInkProvider>
        <FieldInput field={note} onChange={() => {}} today="2026-10-19" testID="note" error="Too long" />
        <FieldInput field={field} onChange={() => {}} today="2026-10-19" testID="where" />
      </ThemeInkProvider>,
    );
    const t = THEME[scheme];
    for (const id of ["note", "where"]) {
      const input = screen.getByTestId(id);
      expect(input.props.placeholderTextColor).toBe(t.placeholder);
      expect(input.props.keyboardAppearance).toBe(t.keyboard);
      expect(StyleSheet.flatten(input.props.style)).toMatchObject({ color: t.ink.ink, backgroundColor: t.ink.bg });
    }
    expect(StyleSheet.flatten(screen.getByTestId("note").props.style).borderColor).toBe(t.ink.bad);
    expect(StyleSheet.flatten(screen.getByTestId("where").props.style).borderColor).toBe(t.ink.lineStrong);
  });

  it.each(["light", "dark"] as const)("a yes/no switch's on track shows on the %s page", (scheme) => {
    act(() => setAppearance(scheme));
    const yes = { key: "paid", label: "Paid", type: "boolean" as const, options: {} };
    render(
      <ThemeInkProvider>
        <FieldInput field={yes} onChange={() => {}} today="2026-10-19" testID="paid" />
      </ThemeInkProvider>,
    );
    const t = THEME[scheme];
    // The default accent is near-black: on the light page it shows; on the dark page the switch takes the brand blue.
    const { onTintColor, tintColor } = screen.getByTestId("paid").props;
    expect(onTintColor).toBe(t.dark ? t.brand : COLORS.accent);
    expect(tintColor).toBe(t.ink.surface2);
  });
});
