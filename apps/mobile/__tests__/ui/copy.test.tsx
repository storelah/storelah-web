import { render, screen } from "@testing-library/react-native";
import { Alert, Platform } from "react-native";

import { headerTitle } from "../../src/features/shell/headers";
import { confirmDestructive, inform } from "../../src/ui/alerts";
import { Banner } from "../../src/ui/Banner";
import { Button } from "../../src/ui/Button";
import { KEEP_CAPITALISED, label } from "../../src/ui/copy";
import { ListRow } from "../../src/ui/ListRow";
import { Menu } from "../../src/ui/Menu";
import { APP_ROOT, join, read, relative, sources } from "../../test-utils/sources";

const os = Platform.OS;
const setOS = (value: typeof Platform.OS) => Object.defineProperty(Platform, "OS", { value, configurable: true });
afterEach(() => setOS(os));

const noop = () => {};

describe("label", () => {
  it("leaves title case as written on iOS", () => {
    setOS("ios");
    for (const text of ["Sign Out", "Delete Account", "Move Earlier/Later", "Use This Template", "Start Talking"]) {
      expect(label(text)).toBe(text);
    }
    expect(label`Open ${"Gym Log"}`).toBe("Open Gym Log");
  });

  it("is sentence case on Android", () => {
    setOS("android");
    expect(label("Sign Out")).toBe("Sign out");
    expect(label("Delete Account")).toBe("Delete account");
    expect(label("Privacy Policy")).toBe("Privacy policy");
    expect(label("Add Entry")).toBe("Add entry");
    expect(label("Use This Template")).toBe("Use this template");
    expect(label("Create App")).toBe("Create app");
    expect(label("Start Talking")).toBe("Start talking");
    expect(label("Add Component")).toBe("Add component");
    expect(label("Open App")).toBe("Open app");
    expect(label("Move Earlier/Later")).toBe("Move earlier/later");
    expect(label("Edit Name & Icon")).toBe("Edit name & icon");
    expect(label("Move To…")).toBe("Move to…");
    expect(label("Don't Ask Again")).toBe("Don't ask again");
  });

  it("keeps brand names, proper nouns, acronyms and mixed case on Android", () => {
    setOS("android");
    for (const name of KEEP_CAPITALISED) expect(label(`Use ${name}`)).toBe(`Use ${name}`);
    expect(label("Continue with Google")).toBe("Continue with Google");
    expect(label("Can't Reach Storelah")).toBe("Can't reach Storelah");
    expect(label("Speech By Grok Via OpenRouter")).toBe("Speech by Grok via OpenRouter");
    expect(label("Ask The AI")).toBe("Ask the AI");
    expect(label("Open On iPhone")).toBe("Open on iPhone");
    expect(label("Say What I Said")).toBe("Say what I said");
  });

  it("keeps the first word of each sentence on Android", () => {
    setOS("android");
    expect(label("Saved. Undo It")).toBe("Saved. Undo it");
    expect(label("Not Saved: Try Again")).toBe("Not saved: Try again");
  });

  it("never cases the names a tagged label carries", () => {
    setOS("android");
    expect(label`Open ${"Gym Log"}`).toBe("Open Gym Log");
    expect(label`Save To ${"Daily Spending"}`).toBe("Save to Daily Spending");
    // A name that opens the label is its first word: the copy after it is lowered.
    expect(label`${"Gym Log"} Did Not Load`).toBe("Gym Log did not load");
    expect(label`“${"Weekly Budget"}” Is Published`).toBe("“Weekly Budget” is published");
    expect(label`Delete ${3}`).toBe("Delete 3");
  });
});

describe("primitives on Android", () => {
  beforeEach(() => setOS("android"));

  it("show their control copy in sentence case, named the same for TalkBack", () => {
    render(
      <>
        <Button label="Use This Template" onPress={noop} testID="use" />
        <ListRow title="Privacy Policy" onPress={noop} testID="privacy" />
        <ListRow title="Sign Out" testID="sign-out" />
        <Banner
          tone="bad"
          title="Couldn't Reach Storelah"
          action={{ label: "Try Again", onPress: noop }}
          onDismiss={noop}
          testID="banner"
        />
        <Menu
          label="Gym Log options"
          title="Gym Log"
          items={[
            { label: "Move Earlier", icon: "moveEarlier", onPress: noop, testID: "earlier" },
            { label: "Delete App", icon: "delete", onPress: noop, destructive: true },
          ]}
        />
      </>,
    );
    expect(screen.getByText("Use this template")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Use this template" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Privacy policy" })).toBeOnTheScreen();
    expect(screen.getByText("Sign out")).toBeOnTheScreen();
    expect(screen.getByText("Couldn't reach Storelah")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeOnTheScreen();
    expect(screen.getByRole("menuitem", { name: "Move earlier" })).toBeOnTheScreen();
    expect(screen.getByText("Delete app")).toBeOnTheScreen();
    // What the menu is about (an app's name) is never cased.
    expect(screen.getByText("Gym Log")).toBeOnTheScreen();
    expect(screen.getByLabelText("Gym Log options")).toBeOnTheScreen();
    // Maestro finds controls by testID and the dismiss control by its name: neither changes.
    for (const id of ["use", "privacy", "sign-out", "banner", "earlier"])
      expect(screen.getByTestId(id)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeOnTheScreen();
  });

  it("show user content verbatim", () => {
    render(
      <>
        <Button label="Weekly Budget Form" verbatim onPress={noop} />
        <Button label={label`Open ${"Gym Log"}`} verbatim onPress={noop} />
        <ListRow title="My Gym Template" verbatim onPress={noop} />
        <Banner tone="bad" title={label`${"Daily Spending"} did not load`} verbatim />
      </>,
    );
    expect(screen.getByRole("button", { name: "Weekly Budget Form" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Open Gym Log" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "My Gym Template" })).toBeOnTheScreen();
    expect(screen.getByText("Daily Spending did not load")).toBeOnTheScreen();
  });

  it("keep an accessibility label given to them as given", () => {
    render(<Button label="Delete 3" accessibilityLabel="Delete 3 Entries" onPress={noop} />);
    expect(screen.getByRole("button", { name: "Delete 3 Entries" })).toBeOnTheScreen();
  });

  it("header titles are sentence case", () => {
    expect(headerTitle("Delete Account")).toBe("Delete account");
    expect(headerTitle("Settings")).toBe("Settings");
  });

  it("a ListRow's trailing value is cased like its title", () => {
    render(<ListRow title="Sign Out" value="Signing Out…" testID="sign-out" />);
    expect(screen.getByTestId("sign-out-value")).toHaveTextContent("Signing out…");
  });

  it("alerts name their title and action the way the controls that open them do", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    void confirmDestructive("Delete Your Account?", "This can't be undone.", "Delete Account");
    expect(alert).toHaveBeenLastCalledWith(
      "Delete your account?",
      "This can't be undone.",
      [expect.objectContaining({ text: "Cancel" }), expect.objectContaining({ text: "Delete account" })],
      expect.anything(),
    );
    void inform("Account Deleted", "Your account and its data were deleted.");
    expect(alert).toHaveBeenLastCalledWith(
      "Account deleted",
      "Your account and its data were deleted.",
      expect.anything(),
      expect.anything(),
    );
    // A title naming user content is cased by the caller and shown as given.
    void confirmDestructive(label`Delete “${"Gym Log"}”?`, "Gone for good.", "Delete App", { verbatim: true });
    expect(alert).toHaveBeenLastCalledWith(
      "Delete “Gym Log”?",
      "Gone for good.",
      [expect.anything(), expect.objectContaining({ text: "Delete app" })],
      expect.anything(),
    );
    alert.mockRestore();
  });
});

describe("primitives on iOS", () => {
  beforeEach(() => setOS("ios"));

  it("show their control copy in title case", () => {
    render(
      <>
        <Button label="Use This Template" onPress={noop} />
        <ListRow title="Privacy Policy" onPress={noop} />
        <Banner tone="info" title="Read-only Session" action={{ label: "Try Again", onPress: noop }} />
        <Menu label="Gym Log options" items={[{ label: "Move Later", icon: "moveLater", onPress: noop }]} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Use This Template" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Privacy Policy" })).toBeOnTheScreen();
    expect(screen.getByText("Read-only Session")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try Again" })).toBeOnTheScreen();
    expect(screen.getByRole("menuitem", { name: "Move Later" })).toBeOnTheScreen();
    expect(headerTitle("Delete Account")).toBe("Delete Account");
  });
});

describe("copy drawn outside a primitive", () => {
  // Raw <Text> is not a primitive, so a heading or hand-drawn title written as a literal child skips `label`. Every
  // literal child must already read the same in sentence case, or go through `label` (ui/copy.ts).
  it("passes title-case literals through label", () => {
    setOS("android");
    // Multi-word product names stay as written in prose (Apple's "Hide My Email").
    const names = /Hide My Email/g;
    const literal = /<Text\b[^>]*>([^<{}]+)<\/Text>/g;
    const missed: string[] = [];
    for (const file of [...sources(join(APP_ROOT, "src")), ...sources(join(APP_ROOT, "app"))]) {
      for (const [, child] of read(file).matchAll(literal)) {
        const text = child
          .replace(/\s+/g, " ")
          .replace(/&apos;/g, "'")
          .replace(names, "Apple")
          .trim();
        if (text && label(text) !== text) missed.push(`${relative(APP_ROOT, file)}: ${text}`);
      }
    }
    expect(missed).toEqual([]);
  });
});
