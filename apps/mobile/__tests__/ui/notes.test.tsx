// Round 97 (founder: "use a library where they can format underline, italic, bullet points, bold and basic stuff"): a
// note drawn in full (NoteText: the preview, board noteHtml) and typed in (NoteEditor: react-native-enriched-html,
// mocked in __mocks__), with the board's format bar, its limit counting the words and not the marks.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { NoteField } from "@/features/setup/Drawer";
import { setAppearance } from "@/ui/appearance";
import { NoteEditor } from "@/ui/NoteEditor";
import { NoteText } from "@/ui/NoteText";
import { FONTS, THEME } from "@/ui/tokens";

/** The commands the mocked editor was given (__mocks__/react-native-enriched-html.tsx). */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the mock's own helper, not in the package's types
const { __commands } = require("react-native-enriched-html") as { __commands: string[] };

afterEach(() => act(() => setAppearance("system")));

/** The board's voice sample (poc.html VOICE, "Plan the team offsite"). */
const SAMPLE = "- Book the venue\n- Lunch for **12 people**\n- Share the *Offsite plan* by **Thursday**";

const styleOf = (el: { props: { style?: unknown } }): Record<string, unknown> =>
  StyleSheet.flatten(el.props.style as never) ?? {};

describe("a note drawn in full", () => {
  it.each(["light", "dark"] as const)("draws its bullets and marks in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    render(<NoteText note={SAMPLE} style={{ fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 }} testID="n" />);
    expect(screen.getByTestId("n")).toHaveTextContent(
      "•Book the venue•Lunch for 12 people•Share the Offsite plan by Thursday",
    );
    // No mark is left as words.
    expect(screen.queryByText(/\*/)).toBeNull();
    // Bold in SemiBold and the ink (`.sv-note strong`), italic in Geist's italic face.
    expect(styleOf(screen.getByText("12 people"))).toMatchObject({ fontFamily: FONTS.semibold, color: t.ink.ink });
    expect(styleOf(screen.getByText("Offsite plan"))).toMatchObject({ fontFamily: FONTS.italic });
    // The markers in ink-3, in the list's 24.
    const bullets = screen.getAllByText("•");
    expect(bullets).toHaveLength(3);
    expect(styleOf(bullets[0]!)).toMatchObject({ color: t.secondaryText, width: 24 });
  });

  it("numbers count, underline underlines, an empty line keeps its height", () => {
    render(<NoteText note={"Steps\n1. one\n2. <u>two</u>\n\n***both***"} testID="n" />);
    expect(screen.getByText("1.")).toBeTruthy();
    expect(screen.getByText("2.")).toBeTruthy();
    expect(styleOf(screen.getByText("two"))).toMatchObject({ textDecorationLine: "underline" });
    expect(styleOf(screen.getByText("both"))).toMatchObject({ fontFamily: FONTS.semiboldItalic });
    expect(screen.getByTestId("n-line-3")).toHaveTextContent("\u200b");
  });

  it("a plain note is one Text, as before", () => {
    render(<NoteText note="With Wei" style={{ fontSize: 16 }} testID="n" />);
    const note = screen.getByTestId("n");
    // One host Text: no list's rows round it.
    expect(note.type).toBe("Text");
    expect(note).toHaveTextContent("With Wei");
    expect(styleOf(note)).toMatchObject({ fontSize: 16 });
  });
});

describe("a note's editor", () => {
  const draw = (value: string, onChange = jest.fn(), max = 400) => {
    render(
      <NoteEditor
        value={value}
        onChange={onChange}
        max={max}
        placeholder="Add a note"
        accessibilityLabel="Note"
        style={{ fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 }}
        testID="note"
      />,
    );
    return onChange;
  };

  beforeEach(() => {
    __commands.length = 0;
  });

  it("opens on the note and gives back what's typed as the note's text", () => {
    const onChange = draw(SAMPLE);
    const input = screen.getByTestId("note");
    expect(input.props.value).toBe(SAMPLE);
    expect(input.props).toMatchObject({ selectionColor: THEME.light.brandInk, cursorColor: THEME.light.brandInk });
    fireEvent.changeText(input, `${SAMPLE}\n- And **more**`);
    expect(onChange).toHaveBeenLastCalledWith(`${SAMPLE}\n- And **more**`);
  });

  it("shows the format bar only while it's typed in, each format pressed while on", () => {
    draw("");
    expect(screen.queryByTestId("note-format")).toBeNull();
    fireEvent(screen.getByTestId("note"), "focus");
    expect(screen.getByLabelText("Format the note")).toBeTruthy();
    for (const label of ["Bold", "Italic", "Underline", "Bullet list"])
      expect(screen.getByLabelText(label)).toBeTruthy();
    const bold = screen.getByTestId("note-format-bold");
    expect(styleOf(bold)).toMatchObject({
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: THEME.light.ink.surface2,
    });
    fireEvent.press(bold);
    expect(__commands).toEqual(["bold"]);
    expect(screen.getByTestId("note-format-bold").props.accessibilityState).toMatchObject({ selected: true });
    expect(styleOf(screen.getByTestId("note-format-bold")).backgroundColor).not.toBe(THEME.light.ink.surface2);
    fireEvent.press(screen.getByTestId("note-format-unorderedList"));
    expect(__commands).toEqual(["bold", "unorderedList"]);
    fireEvent(screen.getByTestId("note"), "blur");
    expect(screen.queryByTestId("note-format")).toBeNull();
  });

  it("counts the words against the limit, not the marks", () => {
    const onChange = draw("", jest.fn(), 10);
    const input = screen.getByTestId("note");
    // Ten letters in bold are ten, not fourteen.
    fireEvent.changeText(input, "**abcdefghij**");
    expect(onChange).toHaveBeenLastCalledWith("**abcdefghij**");
    // One more is taken back: the editor is given the note it had.
    fireEvent.changeText(input, "**abcdefghijk**");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(__commands).toContain("setValue");
    expect(screen.getByTestId("note").props.value).toBe("**abcdefghij**");
  });

  it("never cuts a note already past the limit, and lets it shrink", () => {
    const onChange = draw("abcdefghijkl", jest.fn(), 10);
    fireEvent.changeText(screen.getByTestId("note"), "abcdefghijk");
    expect(onChange).toHaveBeenLastCalledWith("abcdefghijk");
  });

  it("doesn't take the editor reading a note back its own way as a change", () => {
    const onChange = draw("* a\n• b ");
    fireEvent.changeText(screen.getByTestId("note"), "- a\n- b");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes a note changed from outside", () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <NoteEditor value="Old" onChange={onChange} max={400} accessibilityLabel="Note" style={{}} testID="note" />,
    );
    rerender(
      <NoteEditor
        value="- New **one**"
        onChange={onChange}
        max={400}
        accessibilityLabel="Note"
        style={{}}
        testID="note"
      />,
    );
    expect(screen.getByTestId("note").props.value).toBe("- New **one**");
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("an add form's note field", () => {
  it.each(["light", "dark"] as const)("keeps the field's look in %s, darker while typed in, no ring", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    render(
      <NoteField
        value=""
        onChangeText={() => {}}
        lines={4}
        maxLength={400}
        accessibilityLabel="Notes"
        testID="notes"
      />,
    );
    const field = screen.getByTestId("notes");
    expect(styleOf(field)).toMatchObject({
      backgroundColor: t.ink.surface,
      borderRadius: 10,
      fontSize: 18,
      maxHeight: 114,
    });
    expect(styleOf(field).borderWidth).toBeUndefined();
    fireEvent(field, "focus");
    expect(styleOf(screen.getByTestId("notes"))).toMatchObject({ backgroundColor: t.ink.surface2 });
    expect(screen.getByTestId("notes-format")).toBeTruthy();
  });
});
