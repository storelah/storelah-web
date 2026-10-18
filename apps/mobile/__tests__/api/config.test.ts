import { DEV_API_URL, PRODUCTION_API_URL, resolveApiUrl } from "@/lib/api/config";

describe("resolveApiUrl", () => {
  it("prefers EXPO_PUBLIC_API_URL, without a trailing slash", () => {
    expect(resolveApiUrl({ envUrl: "https://staging.example.test/", isDev: false })).toBe(
      "https://staging.example.test",
    );
  });

  it("points a development bundle at the dev server on localhost", () => {
    expect(resolveApiUrl({ envUrl: " ", isDev: true })).toBe(DEV_API_URL);
    expect(DEV_API_URL).toBe("http://localhost:3000");
  });

  it("points a release bundle at production", () => {
    expect(resolveApiUrl({ isDev: false })).toBe(PRODUCTION_API_URL);
  });
});
