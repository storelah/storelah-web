// Who is signed in (features/profile/ProfileCard.tsx): with no picture, the name's first letter on the grey, or the
// email's when the name is blank (as Home's profile button), never an empty circle.
import { render, screen, within } from "@testing-library/react-native";

import { ProfileCard } from "@/features/profile/ProfileCard";

test("draws the name's initial with no picture", () => {
  render(<ProfileCard user={{ name: "aisyah", email: "zed@example.com", image: null }} />);
  expect(within(screen.getByTestId("profile-initial")).getByText("A")).toBeOnTheScreen();
});

test("draws the email's initial when the name is blank", () => {
  render(<ProfileCard user={{ name: "  ", email: "zed@example.com", image: null }} />);
  expect(within(screen.getByTestId("profile-initial")).getByText("Z")).toBeOnTheScreen();
});
