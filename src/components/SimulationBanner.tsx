/**
 * Shown across the top of every page while an admin is simulating another user's account (read-only), so the
 * simulated view can never be mistaken for the admin's own: a fixed amber bar naming whose account this is, the
 * time left, and Exit. Also tidies up a leftover simulate cookie that no longer checks out (it would otherwise keep
 * API writes refused with no visible reason). Renders nothing otherwise.
 */
import { getAccess } from "@/lib/access";
import { minutesLeft } from "@/lib/admin/simulation";
import { hasSimulationCookie } from "@/lib/admin/simulation-request";
import { SimulationBar } from "./SimulationBar";

export async function SimulationBanner() {
  const access = await getAccess();
  if (access.signedIn && access.simulation) {
    return (
      <SimulationBar
        mode="active"
        name={access.name}
        email={access.email}
        adminName={access.simulation.adminName}
        expiresAt={access.simulation.expiresAt.toISOString()}
        minutesLeft={minutesLeft(access.simulation)}
      />
    );
  }
  if (await hasSimulationCookie()) return <SimulationBar mode="stale" />;
  return null;
}
