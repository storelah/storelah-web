"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CONSENT_INTRO, CONSENT_PROCESSORS } from "@storelah/shared/ai/consent";
import { routes } from "@storelah/shared/api/routes";
import { useSignOut } from "@/components/auth/SignOutButton";
import { Button, ButtonLink, Card, PageTitle } from "@/components/ui";

const FAILED = "Couldn't continue. Check your connection, then try again.";

/**
 * The AI processing consent, in place of the app until the person agrees (the (app) layout draws it while their account
 * has no aiConsentAt). The same words as the Expo app's consent screen (@storelah/shared/ai/consent). Agreeing records
 * it on the account (POST /api/me/consent), so the phone does not ask again, then refreshes: the app appears on the
 * page they asked for.
 */
export function ConsentGate() {
  const router = useRouter();
  const { busy: leaving, signOut } = useSignOut();
  const [agreeing, setAgreeing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function agree() {
    setAgreeing(true);
    setError(null);
    const res = await fetch(routes.meConsent(), { method: "POST" }).catch(() => null);
    if (res?.ok) {
      router.refresh();
      return;
    }
    // The server's reason when it gave one (signed out, read-only), else the connection.
    const body = (await res?.json().catch(() => null)) as { error?: unknown } | null | undefined;
    setError(typeof body?.error === "string" ? body.error : FAILED);
    setAgreeing(false);
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <PageTitle>Before you start</PageTitle>
      <p className="text-base text-ink-2">{CONSENT_INTRO}</p>
      <Card>
        <ul className="flex flex-col gap-4 text-base text-ink">
          {CONSENT_PROCESSORS.map((p) => (
            <li key={p.name}>
              <span className="font-medium">{p.name}</span> {p.does}
            </li>
          ))}
        </ul>
      </Card>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <Button size="lg" disabled={agreeing || leaving} onClick={agree}>
          {agreeing ? "Saving…" : "Agree and continue"}
        </Button>
        <ButtonLink href="/privacy" variant="ghost">
          Privacy policy
        </ButtonLink>
        <Button variant="ghost" disabled={agreeing || leaving} onClick={signOut}>
          {leaving ? "Logging out…" : "Use another account"}
        </Button>
      </div>
    </div>
  );
}
