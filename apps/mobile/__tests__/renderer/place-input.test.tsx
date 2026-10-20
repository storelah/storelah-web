import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Location from "expo-location";

import { FieldValueInput } from "@/features/capture/held/EntryFields";
import { FieldInput } from "@/renderer/FieldInput";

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
