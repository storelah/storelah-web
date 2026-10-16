import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";

/**
 * Tells a read-only account that changes are off (the web's SimulationBanner). Every tab screen renders it first in
 * its content, so it scrolls with the screen under the large title; Home, which has no title, under its top sheet.
 */
export function ReadOnlyNotice() {
  const { state } = useSession();
  if (state !== "readOnly") return null;
  return (
    <Banner
      testID="read-only-notice"
      title="Read-only"
      message="You can look around, but changes are turned off for this account."
    />
  );
}
