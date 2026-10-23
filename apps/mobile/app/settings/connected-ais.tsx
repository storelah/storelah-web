import { ConnectedAis } from "@/features/profile/ConnectedAis";
import { useMe } from "@/lib/api/queries/me";

/** Settings → Connected AIs. A read-only (simulated) session sees it all and can disconnect or clear nothing. */
export default function ConnectedAisScreen() {
  const { data: me } = useMe();
  return <ConnectedAis readOnly={me?.readOnly ?? true} />;
}
