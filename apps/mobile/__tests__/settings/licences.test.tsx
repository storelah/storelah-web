// Settings › Licences: every notice the app shows is its project's own text. The ones with a copy in the repo are held to
// it word for word (Geist's OFL.txt, Hugeicons' LICENSE.md, the Fluent Emoji notice in THIRD_PARTY_NOTICES.md); the
// screen lists each project with its notice, in both schemes.
import { act, render, screen } from "@testing-library/react-native";

import { Licences } from "@/features/profile/Licences";
import { LICENCES, MIT_BODY, OFL_TEXT } from "@/features/profile/licence-notices";
import { setAppearance } from "@/ui/appearance";
import { PAGE_DARK_INK, ThemeInkProvider, COLORS } from "@/ui/tokens";

import { APP_ROOT, join, read as readFile } from "../../test-utils/sources";

/** A licence file's text without its trailing newline. */
const read = (path: string) => readFile(path).replace(/\n+$/, "");
/** Where a package's files are (there is no @types/node in the app, so require.resolve is typed here). */
const packageDir = (name: string) =>
  join((require as unknown as { resolve: (id: string) => string }).resolve(`${name}/package.json`), "..");
const textOf = (name: string) => LICENCES.find((l) => l.name === name)?.text;

afterEach(() => act(() => setAppearance("system")));

describe("the notices", () => {
  it("gives Geist the font's own OFL.txt", () => {
    expect(OFL_TEXT).toBe(read(join(APP_ROOT, "assets/fonts/OFL.txt")));
    expect(textOf("Geist and Geist Mono")).toBe(OFL_TEXT);
  });

  it("gives Hugeicons its package's LICENSE.md", () => {
    expect(textOf("Hugeicons")).toBe(read(join(packageDir("@hugeicons/core-free-icons"), "LICENSE.md")));
  });

  it("gives Fluent Emoji the notice THIRD_PARTY_NOTICES.md keeps", () => {
    const notices = readFile(join(APP_ROOT, "..", "..", "THIRD_PARTY_NOTICES.md"));
    const fluent = notices.match(/```\n(MIT License\n\nCopyright \(c\) Microsoft Corporation\.[\s\S]*?)\n```/)?.[1];
    expect(textOf("Fluent Emoji")).toBe(fluent);
  });

  it("covers the icons Lucide draws from Feather with Feather's MIT notice", () => {
    expect(textOf("Lucide")).toMatch(/^ISC License\n\nCopyright \(c\) \d{4} Lucide Icons and Contributors/);
    expect(textOf("Lucide")).toContain("Copyright (c) 2013-present Cole Bemis");
    expect(textOf("Lucide")?.endsWith(MIT_BODY)).toBe(true);
  });

  it("names Phosphor, Lucide and every font and icon set the app ships, each with a source", () => {
    expect(LICENCES.map((l) => l.name)).toEqual([
      "Geist and Geist Mono",
      "Hugeicons",
      "Phosphor Icons",
      "Lucide",
      "Fluent Emoji",
    ]);
    for (const l of LICENCES) expect(l.source).toMatch(/^https:\/\//);
  });
});

describe("the screen", () => {
  const show = () =>
    render(
      <ThemeInkProvider>
        <Licences />
      </ThemeInkProvider>,
    );

  it("lists each project with its use, its licence and its notice", () => {
    show();
    for (const l of LICENCES) {
      expect(screen.getByText(l.name)).toBeOnTheScreen();
      expect(screen.getByText(`${l.use} · ${l.licence}`)).toBeOnTheScreen();
      expect(screen.getByText(l.text)).toBeOnTheScreen();
    }
  });

  it("draws on the page's white in light and on the dark page in dark", () => {
    show();
    expect(screen.getByTestId("licences-screen")).toHaveStyle({ backgroundColor: COLORS.bg });
    act(() => setAppearance("dark"));
    expect(screen.getByTestId("licences-screen")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.bg });
    expect(screen.getByText(OFL_TEXT)).toHaveStyle({ color: PAGE_DARK_INK.ink2 });
  });
});
