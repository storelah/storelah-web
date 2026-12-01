// A commitment's preview (features/record/CommitmentPreview.tsx) when its app's money facts can't be read and none are
// kept: it says so with Try Again, as a row's preview does (RowDrawer's NotLoaded), never a skeleton that stays.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CommitmentPreview } from "@/features/record/CommitmentPreview";
import { ApiFailure } from "@/lib/api/client";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

const FACTS = {
  commitments: [{ id: "netflix", what: "Netflix", amount: 5_500, day: 20, from: "2026-01-01", until: null }],
  state: { currency: "MYR" },
};

test("a failed read with nothing kept says it did not load, and Try Again reads it again", async () => {
  mockApiFetch.mockRejectedValueOnce(new ApiFailure(500, "error", "Server error"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <CommitmentPreview
          app={{ slug: "finance", name: "Expenses", templateSlug: "expenses" }}
          id="netflix"
          name="Netflix"
          onClose={() => {}}
        />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  expect(await screen.findByText("This did not load")).toBeOnTheScreen();
  expect(screen.getByText("Check your connection, then try again.")).toBeOnTheScreen();
  expect(screen.getByText("Netflix")).toBeOnTheScreen();
  expect(screen.queryByTestId("commitment-preview-loading")).toBeNull();
  mockApiFetch.mockResolvedValueOnce({ facts: FACTS });
  fireEvent.press(screen.getByRole("button", { name: "Try Again" }));
  expect(await screen.findByTestId("commitment-preview")).toBeOnTheScreen();
  expect(screen.getByTestId("commitment-preview-amount")).toHaveTextContent("RM 55.00");
  expect(mockApiFetch).toHaveBeenCalledTimes(2);
});
