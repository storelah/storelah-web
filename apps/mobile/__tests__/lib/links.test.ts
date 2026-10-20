import { LINKS } from "@/lib/links";

describe("LINKS.app", () => {
  it("names the view", () => {
    expect(LINKS.app("money")).toBe("/apps/money");
    expect(LINKS.app("money", "overview")).toBe("/apps/money");
    expect(LINKS.app("money", "data")).toBe("/apps/money?view=data");
    expect(LINKS.app("my money", "data")).toBe("/apps/my%20money?view=data");
  });
});
