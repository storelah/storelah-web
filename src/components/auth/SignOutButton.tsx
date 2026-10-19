"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import { captureQueue } from "@/lib/audio/capture-queue";
import { authClient } from "@/lib/auth-client";

/**
 * Signs out and goes home as a visitor. `busy` is true from the tap until the page has moved on. The capture queue
 * stops first: unsent entries stay in this browser's outbox for this user's next sign-in, never sent as anyone else.
 */
export function useSignOut() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    captureQueue.unbind();
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }
  return { busy, signOut };
}

export function SignOutButton() {
  const { busy, signOut } = useSignOut();
  return (
    <Button variant="secondary" disabled={busy} onClick={signOut}>
      {busy ? "Logging out…" : "Log out"}
    </Button>
  );
}
