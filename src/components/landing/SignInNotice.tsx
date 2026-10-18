"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { SIGN_IN_ERROR_PARAM, signInErrorMessage } from "@/lib/sign-in-error";

/**
 * A plain line above the landing headline when Google sign-in was cancelled or failed: Better Auth sends the browser back
 * here with `?error=<code>` (src/lib/sign-in-error.ts). The code is then dropped from the address, keeping `?next=`, so
 * a reload or a shared link does not show it again; the line stays until they leave or try again.
 */
export function SignInNotice() {
  const params = useSearchParams();
  const [message] = useState(() => signInErrorMessage(params.get(SIGN_IN_ERROR_PARAM)));

  useEffect(() => {
    if (!message) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(SIGN_IN_ERROR_PARAM);
    url.searchParams.delete("error_description");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [message]);

  if (!message) return null;
  return (
    <p
      role="alert"
      className="mb-5 max-w-full rounded-full border border-[#fecaca] bg-[#fef2f2] px-4 py-2 text-center text-[13px] font-medium text-[#b91c1c] sm:top-20"
    >
      {message}
    </p>
  );
}
