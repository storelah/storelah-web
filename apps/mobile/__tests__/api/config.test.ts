import { PRODUCTION_API_URL, resolveApiUrl } from "@/lib/api/config";

describe("resolveApiUrl", () => {
  it("prefers EXPO_PUBLIC_API_URL, without a trailing slash", () => {
    expect(resolveApiUrl({ envUrl: "https://staging.example.test/", isDev: false })).toBe(
      "https://staging.example.test",
    );
  });

  it("points a development bundle at the dev server on Metro's host", () => {
    expect(resolveApiUrl({ isDev: true, metroHostUri: "192.168.1.20:8081" })).toBe("http://192.168.1.20:3000");
  });

  it("falls back to localhost in development without a Metro host", () => {
    expect(resolveApiUrl({ isDev: true, metroHostUri: null })).toBe("http://localhost:3000");
  });

  it("points a release bundle at production", () => {
    expect(resolveApiUrl({ isDev: false, metroHostUri: "192.168.1.20:8081" })).toBe(PRODUCTION_API_URL);
  });
});
