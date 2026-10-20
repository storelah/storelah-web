import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";

import { EntryFields } from "@/features/capture/held/EntryFields";
import { LocationLink } from "@/renderer/LocationLink";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
beforeEach(() => open.mockClear());

describe("LocationLink", () => {
  it("shows the place's words and opens Google Maps at its coordinates", () => {
    render(<LocationLink value={{ label: "Titiwangsa Lake", lat: 3.1789, lng: 101.7036 }} testID="map" />);
    expect(screen.getByText("Titiwangsa Lake")).toBeTruthy();
    fireEvent.press(screen.getByTestId("map"));
    expect(open).toHaveBeenCalledWith("https://www.google.com/maps/search/?api=1&query=3.1789%2C101.7036");
  });

  it("searches the words when there are no coordinates, and shows nothing for no place", () => {
    const { rerender } = render(<LocationLink value={{ label: "KLCC Park" }} testID="map" />);
    fireEvent.press(screen.getByTestId("map"));
    expect(open).toHaveBeenCalledWith("https://www.google.com/maps/search/?api=1&query=KLCC%20Park");
    rerender(<LocationLink value={null} testID="map" />);
    expect(screen.queryByTestId("map")).toBeNull();
  });

  it("is the saved place's row in an entry's details (Notifications)", () => {
    const fields = [
      { key: "distance", label: "Distance", type: "number" as const, options: { unit: "km" } },
      { key: "where", label: "Where", type: "location" as const, options: {} },
    ];
    render(
      <EntryFields
        fields={fields}
        rows={[{ distance: 5, where: { label: "Titiwangsa Lake", lat: 3.1789, lng: 101.7036 } }]}
        editable={false}
      />,
    );
    expect(screen.getByText("Titiwangsa Lake")).toBeTruthy();
    fireEvent.press(screen.getByTestId("entry-fields-0-where-map"));
    expect(open).toHaveBeenCalledTimes(1);
  });
});
