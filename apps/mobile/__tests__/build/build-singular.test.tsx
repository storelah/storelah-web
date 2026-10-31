// One Build at a time (src/features/shell/RootStack.tsx). Build's pick is app-wide and cleared when Build closes, so
// Build > "Browse All" > a template > "Customise Template" must not push a second Build over the first: closing that
// second one would wipe the pick of the Build still underneath. Brought forward, Build picks the template it is brought
// forward with, even the one it opened with. Adopting closes Build into the new app on the Apps tab. The real root
// stack and the real Build route run here.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack, Tabs } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { useEffect, type ReactNode } from "react";
import { Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { TemplateSpec } from "@storelah/shared/templates/spec";

import BuildLayout from "../../app/build/_layout";
import BuildIndexScreen from "../../app/build/index";

import { RootStack } from "@/features/shell/RootStack";
import type { Template } from "@/features/templates/preview";
import { useBuildPick } from "@/store/build-pick";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DEFAULT_TEMPLATES } = require("../../../../src/lib/templates/defaults") as {
  DEFAULT_TEMPLATES: { slug: string; name: string; spec: TemplateSpec }[];
};

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));
// expo-router/testing-library swaps in Reanimated's bare mock, without the useReducedMotion that jest.setup.ts adds and
// Build's controls call (motion is on in tests).
// eslint-disable-next-line @typescript-eslint/no-require-imports
Object.assign(require("react-native-reanimated"), { useReducedMotion: () => false });

const ISO = "2026-10-01T00:00:00Z";
function template(slug: string, name: string, starter = false): Template {
  const seeded = DEFAULT_TEMPLATES[0];
  return {
    slug,
    name,
    description: "Track it",
    goodFor: "People who track",
    story: "",
    examples: [],
    category: "health",
    starter,
    color: null,
    icon: null,
    iconColor: null,
    authorName: "Storelah",
    isDefault: true,
    isMine: false,
    status: "published",
    adoptCount: 0,
    collections: seeded.spec.collections.length,
    components: seeded.spec.components.length,
    componentTypes: [],
    createdAt: ISO,
    updatedAt: ISO,
    publishedAt: ISO,
    spec: seeded.spec,
  };
}

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** How many Build screens are mounted, counted by the real route's mount and unmount. */
let mounted = 0;
function CountedBuild() {
  useEffect(() => {
    mounted += 1;
    return () => {
      mounted -= 1;
    };
  }, []);
  return <BuildIndexScreen />;
}

const METRICS = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
let client: QueryClient;
const Wrapper = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  </SafeAreaProvider>
);

const routes = {
  _layout: RootStack,
  index: () => <Text>apps</Text>,
  onboarding: () => <Text>onboarding</Text>,
  "apps/[slug]/design": () => <Text>design</Text>,
  "apps/[slug]/identity": () => <Text>identity</Text>,
  "apps/[slug]/publish": () => <Text>publish</Text>,
  "build/_layout": BuildLayout,
  "build/index": CountedBuild,
  "build/preview/[slug]": () => <Text>preview</Text>,
  "build/model": () => <Text>models</Text>,
  "templates/index": () => <Text>templates</Text>,
  "templates/[slug]": () => <Text>template page</Text>,
};

/** The params of Build's own route (app/build/index.tsx), what its `useLocalSearchParams` reads. */
function buildParams(view: ReturnType<typeof renderRouter>) {
  const root = view.getRouterState()?.routes[0]?.state;
  return root?.routes.find((r) => r.name === "build")?.state?.routes.find((r) => r.name === "index")?.params;
}

beforeEach(() => {
  mounted = 0;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  useBuildPick.setState({ picked: null, mode: "choose" });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && String(url).endsWith("/api/templates/gym/adopt")) {
      return json({ slug: "gym-2", name: "Gym log" });
    }
    return String(url).endsWith("/api/templates?detail=1")
      ? json({ templates: [template("gym", "Gym log"), template("todo-list", "To-do list", true)], mine: [] })
      : json({ models: [], default: null, quotas: [] });
  });
});
afterEach(() => client.clear());

describe("one Build at a time", () => {
  it("brings the open Build forward with the template picked instead of pushing a second one", async () => {
    const view = renderRouter(routes, { initialUrl: "/build?template=todo-list", wrapper: Wrapper });
    await waitFor(() => expect(useBuildPick.getState().picked?.slug).toBe("todo-list"));
    expect(mounted).toBe(1);

    // "Browse All", a template's page, then its "Customise Template".
    act(() => router.push("/templates"));
    act(() => router.push("/templates/gym"));
    expect(screen.getByText("template page")).toBeOnTheScreen();
    act(() => router.push("/build?template=gym"));

    // Still the one Build, now with the template from the page picked.
    await waitFor(() => expect(useBuildPick.getState().picked?.slug).toBe("gym"));
    expect(mounted).toBe(1);
    expect(view.getPathname()).toBe("/build");
    // The root stack (under expo-router's __root) holds the template's pages, then the one Build on top.
    const stack = view.getRouterState()?.routes[0]?.state;
    expect(stack?.routes.map((r) => r.name)).toEqual(["templates/index", "templates/[slug]", "build"]);

    // Closing it goes back to where the person came from; the pick goes with the only Build there was.
    act(() => router.back());
    expect(view.getPathname()).toBe("/templates/gym");
    expect(mounted).toBe(0);
    expect(useBuildPick.getState().picked).toBeNull();
  });

  it.each([
    ["un-picked with ✕", () => fireEvent.press(screen.getByTestId("build-unpick"))],
    [
      "another one picked from its preview",
      () => act(() => useBuildPick.getState().choose({ slug: "todo-list", name: "To-do list" }, "choose")),
    ],
  ])("picks the template it opened with again after it was %s", async (_how, move) => {
    const view = renderRouter(routes, { initialUrl: "/build?template=gym", wrapper: Wrapper });
    await waitFor(() => expect(useBuildPick.getState().picked?.slug).toBe("gym"));
    // Applied, the param is gone from Build's route (not left as `template=undefined`), so the same template coming
    // back is a change.
    await waitFor(() => expect(buildParams(view)).toEqual({}));
    expect(view.getPathnameWithParams()).toBe("/build");

    // Twice over: brought forward, Build is handed the param again, and it must come off again too, or the next
    // push of the same template would change nothing.
    for (const round of [1, 2]) {
      move();
      expect(useBuildPick.getState().picked?.slug).not.toBe("gym");

      // "Browse All", the same template's page, then its "Customise Template".
      act(() => router.push("/templates"));
      act(() => router.push("/templates/gym"));
      act(() => router.push("/build?template=gym"));

      await waitFor(() =>
        expect({ round, picked: useBuildPick.getState().picked?.slug }).toEqual({ round, picked: "gym" }),
      );
      expect(useBuildPick.getState().mode).toBe("choose");
      expect(mounted).toBe(1);
      expect(screen.getByTestId("build-chosen")).toBeOnTheScreen();
      await waitFor(() => expect({ round, params: buildParams(view) }).toEqual({ round, params: {} }));
    }
  });
});

describe("adopt", () => {
  // The signed-in shell as app/(tabs) lays it out: Apps (its grid, then an app's page) beside Notifications.
  const withTabs = {
    ...routes,
    "(tabs)/_layout": () => <Tabs screenOptions={{ headerShown: false }} />,
    "(tabs)/apps/_layout": () => <Stack />,
    "(tabs)/apps/index": () => <Text>apps grid</Text>,
    "(tabs)/apps/[slug]": () => <Text>app page</Text>,
    "(tabs)/notifications/index": () => <Text>notifications</Text>,
  };

  it("closes Build into the new app on the Apps tab", async () => {
    const view = renderRouter(withTabs, { initialUrl: "/apps", wrapper: Wrapper });
    expect(screen.getByText("apps grid")).toBeOnTheScreen();
    act(() => router.push("/build?template=gym"));
    await waitFor(() => expect(useBuildPick.getState().picked?.slug).toBe("gym"));
    expect(mounted).toBe(1);

    fireEvent.press(await screen.findByTestId("build-create"));

    // Build is gone (and its pick with it); the new app is open over the Apps grid, in the tab shell.
    await waitFor(() => expect(view.getPathname()).toBe("/apps/gym-2"));
    expect(mounted).toBe(0);
    expect(useBuildPick.getState().picked).toBeNull();
    expect(screen.getByText("app page")).toBeOnTheScreen();
    const root = view.getRouterState()?.routes[0]?.state;
    expect(root?.routes.map((r) => r.name)).toEqual(["(tabs)"]);
    // Back from the new app is the Apps grid.
    const apps = root?.routes[0]?.state?.routes.find((r) => r.name === "apps")?.state;
    expect(apps?.routes.map((r) => r.name)).toEqual(["index", "[slug]"]);
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith("/adopt") && init?.method === "POST")).toBe(
      true,
    );
  });
});
