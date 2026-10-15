import { render } from "@testing-library/react-native";

import { Icon, ICONS } from "../../src/ui/Icon";
import { Skeleton } from "../../src/ui/Skeleton";

describe("Skeleton and Icon", () => {
  it("renders a skeleton hidden from assistive tech", () => {
    const { toJSON } = render(<Skeleton width={120} height={12} />);
    expect(toJSON()).toMatchObject({ props: { accessibilityElementsHidden: true } });
  });

  it("every icon name resolves to an icon", () => {
    for (const [name, icon] of Object.entries(ICONS)) {
      expect(Array.isArray(icon)).toBe(true);
      render(<Icon name={name as keyof typeof ICONS} />);
    }
  });
});
