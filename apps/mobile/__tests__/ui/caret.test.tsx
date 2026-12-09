// Round 97 (board `caret-color: var(--brand-ink)`; "no ring on a field; the caret shows it"): the shared text fields
// show the caret and selection in the brand's text blue, and focus draws nothing round them.
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { TextField } from "@/features/structure/inputs";
import { FieldInput } from "@/renderer/FieldInput";
import { setAppearance } from "@/ui/appearance";
import { caretOf, THEME } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

afterEach(() => act(() => setAppearance("system")));

describe("a text field's caret (round 97)", () => {
  it("is Messenger blue, its dark text blue in dark", () => {
    expect(caretOf(THEME.light)).toEqual({ selectionColor: "#0084ff", cursorColor: "#0084ff" });
    expect(caretOf(THEME.dark)).toEqual({ selectionColor: "#5cb0ff", cursorColor: "#5cb0ff" });
  });

  it.each(["light", "dark"] as const)(
    "shows on an entry's field and Settings' field in %s, with no ring on focus",
    (scheme) => {
      act(() => setAppearance(scheme));
      const brand = THEME[scheme].brandInk;
      render(
        <>
          <FieldInput
            field={{ key: "note", label: "Note", type: "text", options: {} }}
            onChange={() => {}}
            today="2026-11-15"
            testID="note"
          />
          <FieldInput
            field={{ key: "where", label: "Where", type: "location", options: {} }}
            onChange={() => {}}
            today="2026-11-15"
            testID="where"
          />
          <TextField label="Name" testID="name" />
        </>,
      );
      for (const id of ["note", "where", "name"]) {
        const input = screen.getByTestId(id);
        expect(input.props).toMatchObject({ selectionColor: brand, cursorColor: brand });
        // Nothing listens for focus, so focus draws nothing: no ring, no border in the brand.
        expect(input.props.onFocus).toBeUndefined();
        expect(StyleSheet.flatten(input.props.style).borderColor).not.toBe(brand);
      }
    },
  );
});
