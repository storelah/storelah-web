// A template page always has the gallery below it in the templates stack (app/templates/_layout.tsx's anchor), so its
// back button leads somewhere: pushed from Settings > Your Templates, and opened cold from a storelah://templates/<slug>
// link. Its exits to the gallery pop to that one instead of stacking a second. The real root stack, the real templates
// layout and the real template screen run here; the gallery, Settings and the root stack's other screens are stand-ins.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, renderRouter, screen } from "expo-router/testing-library";
import type { ReactNode } from "react";
import { Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TemplateScreen from "../../app/templates/[slug]";
import * as TemplatesLayout from "../../app/templates/_layout";

import { YourTemplates } from "@/features/profile/YourTemplates";
import { RootStack } from "@/features/shell/RootStack";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));
// expo-router/testing-library swaps in Reanimated's bare mock, without the useReducedMotion that jest.setup.ts adds and
// the header and list buttons call (motion is on in tests).
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });

// Every template is gone (unpublished or deleted): the page offers the gallery.
globalThis.fetch = jest.fn(
  async () =>
    new Response(JSON.stringify({ error: "Not found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    }),
);

const METRICS = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
let client: QueryClient;
const Wrapper = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  </SafeAreaProvider>
);

const MINE = [{ slug: "gym", name: "Gym log", status: "published", adoptCount: 0 }] as Parameters<
  typeof YourTemplates
>[0]["templates"];

const routes = {
  _layout: RootStack,
  index: () => <Text>apps</Text>,
  onboarding: () => <Text>onboarding</Text>,
  "build/index": () => <Text>build</Text>,
  "apps/[slug]/design": () => <Text>design</Text>,
  "apps/[slug]/identity": () => <Text>identity</Text>,
  "apps/[slug]/publish": () => <Text>publish</Text>,
  "held/[id]": () => <Text>held</Text>,
  "settings/index": () => <YourTemplates templates={MINE} />,
  "templates/_layout": TemplatesLayout,
  "templates/index": () => <Text>gallery</Text>,
  "templates/[slug]": TemplateScreen,
};

beforeEach(() => {
  // No retries (the 404 shows at once) and no garbage-collection timers to keep jest alive.
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => client.clear());

/** The screens of the templates stack, bottom first. */
function templatesStack(view: ReturnType<typeof renderRouter>) {
  const root = view.getRouterState()?.routes[0]?.state;
  return root?.routes.find((r) => r.name === "templates")?.state?.routes.map((r) => r.name);
}

/** "See Templates" on a missing template pops to the gallery below it: one gallery, not a second on top. */
async function seeTemplates(view: ReturnType<typeof renderRouter>) {
  fireEvent.press(await screen.findByText("See Templates"));
  expect(view.getPathname()).toBe("/templates");
  expect(templatesStack(view)).toEqual(["index"]);
}

describe("a template page", () => {
  it("pushed from Your Templates has the gallery below it, and See Templates returns to that gallery", async () => {
    const view = renderRouter(routes, { initialUrl: "/settings", wrapper: Wrapper });
    fireEvent.press(screen.getByTestId("template-gym"));
    expect(screen.getByTestId("template-screen")).toBeOnTheScreen();
    expect(view.getPathname()).toBe("/templates/gym");
    expect(templatesStack(view)).toEqual(["index", "[slug]"]);
    await seeTemplates(view);
  });

  it("opened cold from a link has the gallery below it, and See Templates returns to that gallery", async () => {
    const view = renderRouter(routes, { initialUrl: "/templates/gym", wrapper: Wrapper });
    expect(screen.getByTestId("template-screen")).toBeOnTheScreen();
    expect(templatesStack(view)).toEqual(["index", "[slug]"]);
    await seeTemplates(view);
  });
});
