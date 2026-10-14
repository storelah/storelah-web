import { render, screen } from "@testing-library/react-native";

import Home from "../app/index";

describe("Home placeholder", () => {
  it("renders the app name as a header", () => {
    render(<Home />);
    expect(screen.getByRole("header", { name: "Storelah" })).toBeOnTheScreen();
  });
});
