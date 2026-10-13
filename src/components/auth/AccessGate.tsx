"use client";

/**
 * The pre-release gate for everything outside the build prompt (which has its own, keeping the prompt in place).
 * Visitors can open every page; the first time they try to do something (tap the record button, type an entry)
 * they are asked to sign in with Google, then for the pre-release code. `useGate()` tells a control whether it is
 * locked and opens the right step. The code step also offers "Use another account" (signs out), for someone who
 * signed in with the wrong Google account.
 */
import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { PrereleaseCard } from "@/components/auth/PrereleaseCard";
import { useSignOut } from "@/components/auth/SignOutButton";
import { Button } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";

/** member: may do anything; signed-out: needs Google first; no-code: signed in, needs the pre-release code. */
export type GateStatus = "member" | "signed-out" | "no-code";

const GateContext = createContext<{ locked: boolean; ask: () => void }>({ locked: false, ask: () => {} });

export const useGate = () => useContext(GateContext);

export function GateProvider({ status, children }: { status: GateStatus; children: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { busy: signingOut, signOut } = useSignOut();
  const locked = status !== "member";
  return (
    <GateContext.Provider value={{ locked, ask: () => setOpen(true) }}>
      {children}
      <Modal open={open && status === "signed-out"} onClose={() => setOpen(false)} label="Sign in">
        <div className="space-y-6 text-center">
          <div className="space-y-2">
            <h2 className="text-2xl tracking-tight text-ink">Sign in to start</h2>
            <p className="text-sm text-ink-2">You can look around freely. Recording and building need an account.</p>
          </div>
          <GoogleButton />
        </div>
      </Modal>
      <Modal open={open && status === "no-code"} onClose={() => setOpen(false)} label="Pre-release app login">
        <PrereleaseCard
          onAdmitted={() => {
            setOpen(false);
            router.refresh();
          }}
        />
        <div className="flex justify-center">
          <Button
            variant="ghost"
            size="sm"
            disabled={signingOut}
            onClick={async () => {
              await signOut();
              // Closed before the refresh turns this user into a visitor, so the sign-in step does not open in its place.
              setOpen(false);
            }}
          >
            {signingOut ? "Logging out…" : "Use another account"}
          </Button>
        </div>
      </Modal>
    </GateContext.Provider>
  );
}
