import { DeleteAccount } from "@/features/profile/DeleteAccount";
import { useMe } from "@/lib/api/queries/me";
import { Banner } from "@/ui/Banner";
import { Screen } from "@/ui/Screen";
import { Skeleton } from "@/ui/Skeleton";

export default function DeleteAccountScreen() {
  const { data: me } = useMe();
  if (!me) {
    return (
      <Screen>
        <Skeleton height={44} />
      </Screen>
    );
  }
  // A read-only (simulated) session must never delete the account it is viewing as.
  if (me.readOnly) {
    return (
      <Screen>
        <Banner
          tone="info"
          title="Read-only session"
          message="You can't delete an account while viewing as someone else."
          testID="delete-account-readonly"
        />
      </Screen>
    );
  }
  return <DeleteAccount userId={me.user.id} />;
}
