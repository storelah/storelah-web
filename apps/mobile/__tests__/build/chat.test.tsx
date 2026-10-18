// The build chat (T45a; web BuildPrompt.tsx + BuildChat.tsx): the transport over expo/fetch (only the newest message
// goes up, with the model and template), a recorded stream replayed through it until every part is on screen, an
// answered question sent on by itself, the 400/409/429 refusals in the server's words, and a conversation reopened
// from GET /api/conversations/:id (read afresh each time Build opens it).
import { QueryClient, QueryClientProvider, notifyManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { fetch as expoFetch } from "expo/fetch";
import * as Haptics from "expo-haptics";
import { useEffect, useState, type ReactNode } from "react";
import { KeyboardController } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CHAT_BUSY, CHAT_TOO_LONG } from "@storelah/shared/ai/prompt-limits";
import { BUILD_AI_DISCLOSURE } from "@storelah/shared/build/disclosure";

import {
  ASSISTANT_ID,
  BUILT,
  BUILT_SPEC,
  FIRST_REPLY,
  QUESTION,
  SECOND_REPLY,
  STRUCTURE,
  VIEW,
  droppedResponse,
  streamResponse,
} from "../../test-utils/build-stream";

import { BuildFlow, savedMessages } from "@/features/build/Conversation";
import { BuildChat, canRetry, type BuildChatMessage } from "@/features/build/chat";
import {
  buildFetch,
  buildRequestBody,
  CHAT_CHANGED,
  chatFailure,
  HOLD_LIMIT_S,
  StreamDropped,
} from "@/features/build/transport";
import { ApiFailure } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { useBuildModelStore } from "@/store/build-model";
import { useBuildPick } from "@/store/build-pick";

notifyManager.setNotifyFunction((fn) => act(fn));

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-2222-4333-8444-555555555555" }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
const mockDismissTo = jest.fn();
/** Sets the route's params of the mounted Routed screen (see Routed). */
let mockSetParams: ((params: { c?: string }) => void) | null = null;
const mockReplaceParams = jest.fn((params: { c?: string }) => mockSetParams?.(params));
const mockNavigation = { replaceParams: mockReplaceParams };
const mockRoute: { key: string; name: string; params?: Record<string, string> } = { key: "index-1", name: "index" };
const mockScreen = jest.fn((_props: { options?: Record<string, unknown> }) => null);
jest.mock("expo-router", () => {
  const Stack = ({ children }: { children?: ReactNode }) => children ?? null;
  Stack.Screen = (props: { options?: Record<string, unknown> }) => mockScreen(props);
  return {
    Stack,
    useIsFocused: () => true,
    useNavigation: () => mockNavigation,
    useRoute: () => mockRoute,
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), dismissTo: mockDismissTo, canGoBack: () => true }),
  };
});

const CHAT_ID = "11111111-2222-4333-8444-555555555555";
const SAVED_ID = "99999999-2222-4333-8444-555555555555";
/**
 * POST /api/build's other 409 in the server's words (build-history.ts): the saved conversation is not the one the
 * answer was given in. They name the web's page, so the app shows CHAT_CHANGED in their place.
 */
const STALE = "This conversation changed. Reload the page to see it.";
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const pathOf = (url: unknown) => String(url).replace(/^https?:\/\/[^/]+/, "");

/** Every POST /api/build: its JSON body and headers. */
let builds: { body: Record<string, unknown>; headers: Headers }[] = [];
/** Answers each POST /api/build in turn. */
let replies: (() => Response | Promise<Response>)[] = [];

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const expoFetchMock = expoFetch as unknown as jest.Mock;

/** How many times GET /api/conversations/:id was read. */
const reads = (id: string) =>
  fetchMock.mock.calls.filter(
    ([url, init]: [string, RequestInit | undefined]) =>
      pathOf(url) === `/api/conversations/${id}` && (init?.method ?? "GET") === "GET",
  ).length;

const gym = { slug: "gym", name: "Gym log", icon: null };

function serve(over: Record<string, () => Response> = {}) {
  const handle = async (url: string, init: RequestInit = {}) => {
    const path = pathOf(url);
    const method = init.method ?? "GET";
    if (over[`${method} ${path}`]) return over[`${method} ${path}`]();
    if (method === "POST" && path === "/api/build") {
      builds.push({ body: JSON.parse(String(init.body)), headers: new Headers(init.headers) });
      const next = replies.shift();
      return next ? next() : json(500, { error: "No reply queued" });
    }
    if (path === "/api/apps/gym-log/spec") return json(200, { spec: BUILT_SPEC, warnings: [], skipped: [] });
    if (path === "/api/models") return json(200, { models: ["qwen-max"], default: "qwen-max", quotas: [] });
    if (path.startsWith("/api/templates?")) return json(200, { templates: [], mine: [] });
    if (path === "/api/templates/gym")
      return json(200, { template: { ...gym, spec: { collections: [] } }, warnings: [] });
    return json(404, { error: "Not found" });
  };
  fetchMock.mockImplementation(handle);
  expoFetchMock.mockImplementation(handle);
}

/** Build as app/build/index.tsx renders it: the route's `c` names the conversation, and replaceParams sets it. */
function Routed({ c }: { c?: string }) {
  const [params, setParams] = useState<{ c?: string }>({ c });
  useEffect(() => {
    mockSetParams = setParams;
    return () => {
      mockSetParams = null;
    };
  }, []);
  return <BuildFlow conversation={params.c} />;
}

let client: QueryClient;
/** `node` inside the providers, on this test's query client (so a remount keeps its cache). */
function tree(node: ReactNode) {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, left: 0, right: 0, bottom: 34 },
      }}
    >
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SafeAreaProvider>
  );
}
function show(node: ReactNode) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(tree(node));
}

/** Customising the gym template, then sending `words` from the prompt. */
async function startChat(words = "Three gym days a week") {
  useBuildPick.setState({ picked: gym, mode: "customise" });
  show(<Routed />);
  fireEvent.changeText(await screen.findByTestId("build-prompt-input"), words);
  await act(async () => fireEvent.press(screen.getByTestId("build-prompt-send")));
}

/** The first reply on screen, its question waiting; then that question answered with `option`. */
async function answer(option = QUESTION.options[1]) {
  expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();
  await act(async () => fireEvent.press(screen.getByLabelText(option)));
}

beforeEach(() => {
  builds = [];
  replies = [];
  fetchMock.mockReset();
  expoFetchMock.mockReset();
  mockDismissTo.mockClear();
  mockReplaceParams.mockClear();
  mockScreen.mockClear();
  mockRoute.params = undefined;
  useBuildPick.setState({ picked: null, mode: "choose" });
  useBuildModelStore.setState({ saved: null });
});
afterEach(() => client?.clear());

describe("transport", () => {
  it("sends the conversation's id, only its newest message, and the model and template", () => {
    const messages = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "one" }] },
      { id: "u2", role: "user", parts: [{ type: "text", text: "two" }] },
    ] as BuildChatMessage[];
    expect(buildRequestBody("c1", messages, { model: "qwen-max", template: "gym" })).toEqual({
      id: "c1",
      message: messages[1],
      model: "qwen-max",
      template: "gym",
    });
    expect(buildRequestBody("c1", messages, {})).toEqual({ id: "c1", message: messages[1] });
  });

  it("streams over expo/fetch with the session cookie and x-client, and throws a refusal as its ApiFailure", async () => {
    expoFetchMock.mockResolvedValueOnce(json(200, {}));
    await buildFetch("https://api.test/api/build", { method: "POST", body: "{}" });
    const [, init] = expoFetchMock.mock.calls[0] as [string, { headers: Headers; credentials: string }];
    expect(init.headers.get("cookie")).toBe("storelah.session=abc");
    expect(init.headers.get("x-client")).toBe("ios");
    expect(init.credentials).toBe("omit");

    expoFetchMock.mockResolvedValueOnce(json(409, { error: CHAT_BUSY }));
    const busy = await buildFetch("u", { body: "{}" }).catch((e: unknown) => e);
    expect(busy).toBeInstanceOf(ApiFailure);
    expect(busy).toMatchObject({ status: 409, action: "conflict", message: CHAT_BUSY });

    expoFetchMock.mockResolvedValueOnce(json(429, { error: "Too many.", retryAfter: 30 }, { "retry-after": "30" }));
    expect(await buildFetch("u", { body: "{}" }).catch((e: unknown) => e)).toMatchObject({
      status: 429,
      retryAfter: 30,
    });

    expoFetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await buildFetch("u", { body: "{}" }).catch((e: unknown) => e)).toMatchObject({ status: 0 });
  });

  it("reads a body that drops part way as StreamDropped, and a stopped one as its abort", async () => {
    const first = new TextEncoder().encode(`data: ${JSON.stringify(FIRST_REPLY[0])}\n\n`);
    expoFetchMock.mockResolvedValueOnce(droppedResponse(FIRST_REPLY.slice(0, 1)));
    const reader = (await buildFetch("u", { body: "{}" })).body!.getReader();
    expect((await reader.read()).value).toEqual(first);
    const dropped = await reader.read().catch((e: unknown) => e);
    expect(dropped).toBeInstanceOf(StreamDropped);
    expect(chatFailure(dropped as Error)).toEqual({
      message: "Check your connection, then try again.",
      status: 0,
      retryable: true,
      refused: false,
      stale: false,
    });

    const stop = new AbortController();
    const aborted = Object.assign(new Error("Aborted"), { name: "AbortError" });
    expoFetchMock.mockResolvedValueOnce(droppedResponse([], "ignored"));
    const stopped = (await buildFetch("u", { body: "{}", signal: stop.signal })).body!.getReader();
    stop.abort(aborted);
    expect(await stopped.read().catch((e: unknown) => e)).not.toBeInstanceOf(StreamDropped);
  });

  it("words each failure, holds the send button only for a short 429 wait, and says which can go again", () => {
    expect(chatFailure(undefined)).toBeNull();
    expect(chatFailure(new ApiFailure(400, "error", "Send a message."))).toEqual({
      message: "Send a message.",
      status: 400,
      retryable: false,
      refused: true,
      stale: false,
    });
    // The busy 409 passes once the running reply ends; the changed-conversation one never does.
    expect(chatFailure(new ApiFailure(409, "conflict", CHAT_BUSY))).toMatchObject({ retryable: true, stale: false });
    expect(chatFailure(new ApiFailure(409, "conflict", STALE))).toMatchObject({
      message: CHAT_CHANGED,
      retryable: false,
      stale: true,
    });
    expect(chatFailure(new ApiFailure(429, "limited", "Too many.", 12.2))).toMatchObject({ holdFor: 13 });
    const quota = chatFailure(new ApiFailure(429, "limited", "Quota.", HOLD_LIMIT_S + 1));
    expect(quota).not.toHaveProperty("holdFor");
    expect(quota).toMatchObject({ retryable: false });
    expect(chatFailure(new Error("Could not build the app."))).toEqual({
      message: "Could not build the app.",
      status: 200,
      retryable: false,
      refused: false,
      stale: false,
    });
    expect(chatFailure(new TypeError("Network request failed"))).toMatchObject({
      status: 0,
      retryable: true,
      refused: false,
    });
  });

  it("offers Try Again only for a request that can go again as it was", () => {
    const user = { id: "u1", role: "user", parts: [{ type: "text", text: "Track my lifts" }] } as BuildChatMessage;
    const asked = (state: "input-available" | "output-available") =>
      ({
        id: "a1",
        role: "assistant",
        parts: [
          { type: "step-start" },
          {
            type: "tool-ask_preference",
            toolCallId: "q1",
            state,
            input: QUESTION,
            ...(state === "output-available" ? { output: QUESTION.options[0] } : {}),
          },
        ],
      }) as BuildChatMessage;
    const busy = chatFailure(new ApiFailure(409, "conflict", CHAT_BUSY));
    const offline = chatFailure(new ApiFailure(0, "retry", "Check your connection, then try again."));
    const dropped = chatFailure(new TypeError("Network request failed"));

    // The person's message got no reply: it goes again.
    expect(canRetry([user], busy)).toBe(true);
    expect(canRetry([user], dropped)).toBe(true);
    expect(canRetry([user], chatFailure(new ApiFailure(400, "error", CHAT_TOO_LONG)))).toBe(false);
    expect(canRetry([user], null)).toBe(false);
    // An answer whose automatic send was turned away goes again; one whose reply broke off part way does not.
    expect(canRetry([user, asked("output-available")], busy)).toBe(true);
    expect(canRetry([user, asked("output-available")], offline)).toBe(true);
    expect(canRetry([user, asked("output-available")], dropped)).toBe(false);
    expect(canRetry([user, asked("output-available")], chatFailure(new ApiFailure(409, "conflict", STALE)))).toBe(
      false,
    );
    // A question still waiting for its answer has nothing to send again.
    expect(canRetry([user, asked("input-available")], busy)).toBe(false);
  });
});

const hapticCount = (Haptics as unknown as { __count: (kind: string) => number }).__count;

describe("fixture replay", () => {
  it("draws every part of a recorded conversation, and an answered question goes on by itself", async () => {
    serve();
    replies = [() => streamResponse(FIRST_REPLY), () => streamResponse(SECOND_REPLY)];
    await startChat();

    // The person's words, then the builder's reply as it streams in.
    expect(await screen.findByText("Three gym days a week")).toBeOnTheScreen();
    expect(await screen.findByText("Here is what I would track for your gym days.")).toBeOnTheScreen();
    expect(screen.getByTestId("build-part-structure")).toBeOnTheScreen();
    expect(screen.getByText("Workouts")).toBeOnTheScreen();
    expect(screen.getByText("2 columns")).toBeOnTheScreen();
    expect(screen.getByLabelText("Exercise, text")).toBeOnTheScreen();
    expect(screen.getByLabelText("Weight, number, kg")).toBeOnTheScreen();
    expect(screen.getByText(QUESTION.question)).toBeOnTheScreen();
    // AI made what is on screen: said under the proposed tables, and once under the reply (it ends on its question).
    await waitFor(() => expect(screen.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(2));
    expect(within(screen.getByTestId("build-part-structure")).getByText(BUILD_AI_DISCLOSURE)).toBeOnTheScreen();
    expect(within(screen.getByTestId("build-user-turn")).queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
    // The route names the new conversation, as the web's URL does; the chat on screen stays the one started.
    expect(mockReplaceParams).toHaveBeenCalledWith({ c: CHAT_ID });
    expect(reads(CHAT_ID)).toBe(0);

    expect(builds).toHaveLength(1);
    expect(builds[0].body).toMatchObject({ id: CHAT_ID, template: "gym", model: "qwen-max" });
    expect(builds[0].body.message).toMatchObject({
      role: "user",
      parts: [{ type: "text", text: "Three gym days a week" }],
    });
    expect(builds[0].headers.get("cookie")).toBe("storelah.session=abc");

    // Tapping an answer completes the tool call; the next request goes without another send.
    const dismiss = jest.mocked(KeyboardController.dismiss);
    dismiss.mockClear();
    expect(dismiss).not.toHaveBeenCalled();
    await answer();
    expect(await screen.findByTestId("build-part-app")).toBeOnTheScreen();
    expect(builds).toHaveLength(2);
    expect(builds[1].body.message).toMatchObject({ id: ASSISTANT_ID, role: "assistant" });
    const answered = (builds[1].body.message as BuildChatMessage).parts.find((p) => p.type === "tool-ask_preference");
    expect(answered).toMatchObject({ state: "output-available", output: QUESTION.options[1] });

    expect(screen.getByText(`Built ${BUILT.name}`)).toBeOnTheScreen();
    // The build landing while the chat is open is felt once.
    expect(hapticCount("notification:success")).toBe(1);
    // and puts the keyboard away, so the finished app's card and Open App are in view.
    expect(dismiss).toHaveBeenCalledTimes(1);
    // The finished app is drawn from its exported spec, like a template card.
    expect(screen.getByText("Stores workouts")).toBeOnTheScreen();
    expect(await screen.findByTestId("build-part-view")).toBeOnTheScreen();
    expect(screen.getByText(VIEW.title)).toBeOnTheScreen();
    expect(screen.getByText("Your gym log is ready.")).toBeOnTheScreen();
    // The tables, the finished app and the reply's last words each say AI made them; the person's words never do.
    await waitFor(() => expect(screen.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(3));
    expect(within(screen.getByTestId("build-part-app")).getByText(BUILD_AI_DISCLOSURE)).toBeOnTheScreen();
    expect(within(screen.getByTestId("build-user-turn")).queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
    // The answered question stays as a record, closed.
    expect(screen.getByLabelText(QUESTION.options[1])).toBeDisabled();
    // The header says the app is ready; "Open App" closes Build onto it.
    await waitFor(() =>
      expect(mockScreen.mock.calls.at(-1)?.[0].options).toMatchObject({ title: "Your App Is Ready" }),
    );
    fireEvent.press(screen.getByTestId("app-ready-open"));
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-log");
    // Opening it is navigation, not another outcome.
    expect(hapticCount("notification:success")).toBe(1);
  });
});

describe("disclosure", () => {
  const user = (id: string, text: string): BuildChatMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
  const builder = (id: string, ...parts: BuildChatMessage["parts"]): BuildChatMessage => ({
    id,
    role: "assistant",
    parts,
  });
  const chat = (messages: BuildChatMessage[], busy = false) =>
    show(<BuildChat messages={messages} addToolOutput={jest.fn()} busy={busy} />);

  it("says once, under the builder's newest reply, that AI made it, and never under the person's words", () => {
    chat([user("u1", "Track my lifts")]);
    expect(screen.queryByText(BUILD_AI_DISCLOSURE)).toBeNull();

    chat([
      user("u1", "Track my lifts"),
      builder("a1", { type: "step-start" }, { type: "text", text: "Here is a first idea." }),
      user("u2", "Add the weight"),
      builder("a2", { type: "text", text: "Weight is in." }),
    ]);
    expect(screen.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(1);
    for (const turn of screen.getAllByTestId("build-user-turn")) {
      expect(within(turn).queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
    }
    // It is plain caption text VoiceOver reaches, with Dynamic Type on.
    const line = screen.getByTestId("build-ai-disclosure");
    expect(line).not.toHaveProp("accessibilityElementsHidden", true);
    expect(line).toHaveProp("allowFontScaling", true);
  });

  it("stays on the reply before while the person waits, and waits for a reply to finish arriving", () => {
    const before = builder("a1", { type: "text", text: "Here is a first idea." });
    chat([before, user("u2", "Add the weight")], true);
    expect(screen.getAllByText(BUILD_AI_DISCLOSURE)).toHaveLength(1);

    chat([before, user("u2", "Add the weight"), builder("a2", { type: "text", text: "Weight" })], true);
    expect(screen.queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
  });

  it("is not said under a failed build, where nothing was made to check", () => {
    chat([
      user("u1", "Track my lifts"),
      builder(
        "a1",
        { type: "text", text: "Building it now." },
        { type: "tool-build_app", toolCallId: "b1", state: "output-error", input: { brief: "x" }, errorText: "Down" },
      ),
    ]);
    expect(screen.getByText("Could not build the app")).toBeOnTheScreen();
    expect(screen.queryByText(BUILD_AI_DISCLOSURE)).toBeNull();
  });
});

describe("answers", () => {
  it("sends the person's own words for Something else on by itself, once they are typed", async () => {
    serve();
    replies = [() => streamResponse(FIRST_REPLY), () => streamResponse(SECOND_REPLY)];
    await startChat();
    expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId("question-other"));
    expect(screen.getByTestId("question-continue")).toBeDisabled();
    expect(builds).toHaveLength(1);
    fireEvent.changeText(screen.getByTestId("question-other-input"), "  Every morning ");
    await act(async () => fireEvent.press(screen.getByTestId("question-continue")));

    expect(await screen.findByTestId("build-part-app")).toBeOnTheScreen();
    expect(builds).toHaveLength(2);
    const answered = (builds[1].body.message as BuildChatMessage).parts.find((p) => p.type === "tool-ask_preference");
    expect(answered).toMatchObject({ state: "output-available", output: "Every morning" });
    // Closed, the card keeps the typed words as its record.
    expect(screen.getByLabelText("Something else: Every morning")).toBeDisabled();
  });
});

describe("refusals", () => {
  it("shows a 409 in the server's words and sends the same message again on Try Again", async () => {
    serve();
    replies = [() => json(409, { error: CHAT_BUSY }), () => streamResponse(FIRST_REPLY)];
    await startChat();
    expect(await screen.findByText(CHAT_BUSY)).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByText("Try Again")));
    expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();
    expect(builds).toHaveLength(2);
    expect(builds[1].body.message).toEqual(builds[0].body.message);
    expect(screen.queryByTestId("build-chat-error")).toBeNull();
  });

  it("sends an answer again on Try Again when its automatic send was turned away", async () => {
    serve();
    replies = [
      () => streamResponse(FIRST_REPLY),
      () => json(409, { error: CHAT_BUSY }),
      () => streamResponse(SECOND_REPLY),
    ];
    await startChat();
    await answer();
    expect(await screen.findByText(CHAT_BUSY)).toBeOnTheScreen();
    // The question cannot be answered twice; Try Again sends the answer given, as it went the first time.
    expect(screen.getByLabelText(QUESTION.options[1])).toBeDisabled();
    await act(async () => fireEvent.press(screen.getByText("Try Again")));
    expect(await screen.findByTestId("build-part-app")).toBeOnTheScreen();
    expect(builds).toHaveLength(3);
    expect(builds[2].body.message).toEqual(builds[1].body.message);
    expect(builds[2].body.message).toMatchObject({ id: ASSISTANT_ID, role: "assistant" });
    expect(await screen.findByText("Your gym log is ready.")).toBeOnTheScreen();
    expect(screen.queryByTestId("build-chat-error")).toBeNull();
  });

  it("reads a conversation the server says has changed again on Reload, and goes on from that copy", async () => {
    // Answered on another device meanwhile: the server's copy has the answer and the app built from it.
    const server = {
      id: CHAT_ID,
      title: "Gym",
      templateSlug: "gym",
      messages: [
        { id: "u1", role: "user", parts: [{ type: "text", text: "Three gym days a week" }] },
        {
          id: ASSISTANT_ID,
          role: "assistant",
          parts: [
            { type: "text", text: "Here is what I would track for your gym days." },
            {
              type: "tool-ask_preference",
              toolCallId: "call-ask",
              state: "output-available",
              input: QUESTION,
              output: QUESTION.options[0],
            },
            {
              type: "tool-build_app",
              toolCallId: "call-build",
              state: "output-available",
              input: { brief: "Gym log" },
              output: BUILT,
            },
          ],
        },
      ],
    };
    serve({ [`GET /api/conversations/${CHAT_ID}`]: () => json(200, server) });
    replies = [() => streamResponse(FIRST_REPLY), () => json(409, { error: STALE })];
    await startChat();
    await answer();
    expect(await screen.findByText(CHAT_CHANGED)).toBeOnTheScreen();
    expect(screen.queryByText(STALE)).toBeNull();
    // Sending the same answer again would only meet the same 409.
    expect(screen.queryByText("Try Again")).toBeNull();

    await act(async () => fireEvent.press(screen.getByText("Reload")));
    expect(await screen.findByText(`Built ${BUILT.name}`)).toBeOnTheScreen();
    expect(reads(CHAT_ID)).toBe(1);
    expect(screen.getByLabelText(QUESTION.options[0])).toBeDisabled();
    expect(screen.queryByTestId("build-chat-error")).toBeNull();
    expect(builds).toHaveLength(2);
  });

  it("shows a 429's message and keeps send off until its wait has passed", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      serve();
      replies = [
        () =>
          json(
            429,
            { error: "Too many messages to the builder in a short time. Try again in 20 seconds.", retryAfter: 20 },
            { "retry-after": "20" },
          ),
      ];
      await startChat();
      expect(await screen.findByText(/Try again in 20 seconds/)).toBeOnTheScreen();
      expect(screen.getByText("You can send again in a moment.")).toBeOnTheScreen();
      fireEvent.changeText(screen.getByTestId("build-prompt-input"), "again");
      expect(screen.getByTestId("build-prompt-send")).toBeDisabled();
      expect(screen.queryByText("Try Again")).toBeNull();
      await act(async () => jest.advanceTimersByTime(21_000));
      expect(screen.queryByText("You can send again in a moment.")).toBeNull();
      expect(screen.getByTestId("build-prompt-send")).toBeEnabled();
      expect(screen.getByText("Try Again")).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it("says a reply that dropped before it began is the connection, and sends it again on Try Again", async () => {
    serve();
    replies = [() => droppedResponse([]), () => streamResponse(FIRST_REPLY)];
    await startChat();
    expect(await screen.findByText("Check your connection, then try again.")).toBeOnTheScreen();
    expect(screen.queryByText("The network connection was lost.")).toBeNull();
    await act(async () => fireEvent.press(screen.getByText("Try Again")));
    expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();
    expect(builds).toHaveLength(2);
    expect(builds[1].body.message).toEqual(builds[0].body.message);
    expect(screen.queryByTestId("build-chat-error")).toBeNull();
  });

  it("shows an error the reply streamed in the server's words, without a retry", async () => {
    serve();
    replies = [() => streamResponse([{ type: "start" }, { type: "error", errorText: "Could not build the app." }])];
    await startChat();
    expect(await screen.findByText("Could not build the app.")).toBeOnTheScreen();
    expect(screen.queryByText("Try Again")).toBeNull();
  });

  it("shows a 400 without a retry", async () => {
    serve();
    replies = [() => json(400, { error: CHAT_TOO_LONG })];
    await startChat();
    expect(await screen.findByText(CHAT_TOO_LONG)).toBeOnTheScreen();
    expect(screen.queryByText("Try Again")).toBeNull();
    expect(screen.queryByText("Reload")).toBeNull();
  });
});

describe("reopen", () => {
  const saved = {
    id: SAVED_ID,
    title: "Gym",
    templateSlug: "gym",
    messages: [
      { id: "u1", role: "user", parts: [{ type: "text", text: "Track my lifts" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "text", text: "Done." },
          { type: "tool-build_app", toolCallId: "b1", state: "output-available", input: { brief: "x" }, output: BUILT },
          {
            type: "tool-design_view",
            toolCallId: "v1",
            state: "input-available",
            input: { slug: "gym-log", request: "r" },
          },
        ],
      },
      { not: "a message" },
    ],
  };

  it("reopens a conversation named by the route, with its template, and goes on from it", async () => {
    const dismiss = jest.mocked(KeyboardController.dismiss);
    dismiss.mockClear();
    serve({ [`GET /api/conversations/${SAVED_ID}`]: () => json(200, saved) });
    replies = [() => streamResponse(FIRST_REPLY)];
    show(<Routed c={SAVED_ID} />);
    expect(screen.getByTestId("build-reopening")).toBeOnTheScreen();
    expect(await screen.findByText("Track my lifts")).toBeOnTheScreen();
    expect(await screen.findByTestId("build-part-app")).toBeOnTheScreen();
    // An app built before the chat was reopened is not felt again, nor does it take the keyboard away.
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
    // A tool step that never finished shows as stopped in a reopened conversation, not working.
    expect(screen.getByText("The view was not finished")).toBeOnTheScreen();
    // Its app was built: the header says so.
    expect(mockScreen.mock.calls.at(-1)?.[0].options).toMatchObject({ title: "Your App Is Ready" });
    // The template chip once its name is read.
    expect(await screen.findByTestId("build-prompt-template")).toBeOnTheScreen();

    fireEvent.changeText(screen.getByTestId("build-prompt-input"), "Add a notes column");
    await act(async () => fireEvent.press(screen.getByTestId("build-prompt-send")));
    expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();
    expect(builds[0].body).toMatchObject({ id: SAVED_ID, template: "gym" });
    expect(builds[0].body.message).toMatchObject({
      role: "user",
      parts: [{ type: "text", text: "Add a notes column" }],
    });
  });

  it("reads a reopened conversation afresh each time Build opens it, never from an older copy", async () => {
    // The server's copy once the reply below has ended and been saved.
    const later = {
      ...saved,
      messages: [
        ...saved.messages,
        { id: "u2", role: "user", parts: [{ type: "text", text: "Add a notes column" }] },
        {
          id: ASSISTANT_ID,
          role: "assistant",
          parts: [
            { type: "step-start" },
            { type: "text", text: "Here is what I would track for your gym days.", state: "done" },
            {
              type: "tool-show_structure",
              toolCallId: "call-structure",
              state: "output-available",
              input: STRUCTURE,
              output: "shown",
            },
            { type: "tool-ask_preference", toolCallId: "call-ask", state: "input-available", input: QUESTION },
          ],
        },
      ],
    };
    serve({ [`GET /api/conversations/${SAVED_ID}`]: () => json(200, reads(SAVED_ID) > 1 ? later : saved) });
    replies = [() => streamResponse(FIRST_REPLY)];
    const view = show(<Routed c={SAVED_ID} />);
    expect(await screen.findByText("Track my lifts")).toBeOnTheScreen();
    fireEvent.changeText(screen.getByTestId("build-prompt-input"), "Add a notes column");
    await act(async () => fireEvent.press(screen.getByTestId("build-prompt-send")));
    expect(await screen.findByText(QUESTION.question)).toBeOnTheScreen();
    // The reply has ended: the send button is back.
    expect(await screen.findByLabelText("Send")).toBeOnTheScreen();
    expect(reads(SAVED_ID)).toBe(1);

    // Build closes: with no screen left on it, the copy read at opening is dropped.
    view.rerender(tree(null));
    await waitFor(() => expect(client.getQueryCache().find({ queryKey: qk.conversation(SAVED_ID) })).toBeUndefined());

    // Opened again from Chats: read afresh, with the turn just had and its question still open.
    view.rerender(tree(<Routed c={SAVED_ID} />));
    expect(await screen.findByText("Add a notes column")).toBeOnTheScreen();
    expect(screen.getByText(QUESTION.question)).toBeOnTheScreen();
    expect(screen.getByLabelText(QUESTION.options[0])).toBeEnabled();
    expect(reads(SAVED_ID)).toBe(2);
  });

  it("reads a reopened conversation again on Reload when the server says it has changed", async () => {
    const question = { type: "tool-ask_preference", toolCallId: "q1", input: QUESTION };
    const asking = {
      ...saved,
      messages: [
        { id: "u1", role: "user", parts: [{ type: "text", text: "Track my lifts" }] },
        { id: "a1", role: "assistant", parts: [{ type: "step-start" }, { ...question, state: "input-available" }] },
      ],
    };
    // Answered on another device meanwhile, and the builder went on from that answer.
    const moved = {
      ...asking,
      messages: [
        asking.messages[0],
        {
          id: "a1",
          role: "assistant",
          parts: [
            { type: "step-start" },
            { ...question, state: "output-available", output: QUESTION.options[0] },
            { type: "step-start" },
            { type: "text", text: "Twice a week it is.", state: "done" },
          ],
        },
      ],
    };
    serve({ [`GET /api/conversations/${SAVED_ID}`]: () => json(200, reads(SAVED_ID) > 1 ? moved : asking) });
    replies = [() => json(409, { error: STALE })];
    show(<Routed c={SAVED_ID} />);
    await answer();
    expect(await screen.findByText(CHAT_CHANGED)).toBeOnTheScreen();
    expect(builds[0].body.message).toMatchObject({ id: "a1", role: "assistant" });
    expect(screen.queryByText("Try Again")).toBeNull();

    await act(async () => fireEvent.press(screen.getByText("Reload")));
    expect(await screen.findByText("Twice a week it is.")).toBeOnTheScreen();
    expect(reads(SAVED_ID)).toBe(2);
    expect(screen.getByLabelText(QUESTION.options[0])).toBeDisabled();
    expect(screen.queryByTestId("build-chat-error")).toBeNull();
  });

  it("says when the conversation is gone and starts afresh", async () => {
    serve({ [`GET /api/conversations/${SAVED_ID}`]: () => json(404, { error: "Conversation not found" }) });
    show(<Routed c={SAVED_ID} />);
    expect(await screen.findByText("This conversation is no longer here")).toBeOnTheScreen();
    fireEvent.press(screen.getByText("Start a New Chat"));
    expect(mockReplaceParams).toHaveBeenCalledWith({});
    // Build's pick grid, for a new start.
    expect(await screen.findByText("Pick a Template")).toBeOnTheScreen();
    expect(reads(SAVED_ID)).toBe(1);
  });

  it("reads only well-formed saved messages", () => {
    expect(savedMessages(saved).map((m) => m.id)).toEqual(["u1", "a1"]);
  });
});
