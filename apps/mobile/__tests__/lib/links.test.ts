import { LINKS } from "@/lib/links";

describe("LINKS.app", () => {
  it("names the view, and the table My data opens on", () => {
    expect(LINKS.app("money")).toBe("/apps/money");
    expect(LINKS.app("money", "overview")).toBe("/apps/money");
    expect(LINKS.app("money", "data")).toBe("/apps/money?view=data");
    expect(LINKS.app("money", "data", "expenses")).toBe("/apps/money?view=data&table=expenses");
    expect(LINKS.app("my money", "data", "a&b")).toBe("/apps/my%20money?view=data&table=a%26b");
  });
});
