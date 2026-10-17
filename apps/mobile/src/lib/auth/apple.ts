// Sign in with Apple (01-BACKEND-CONTRACT.md "Apple"): the native sheet hands back an identity token, which goes to
// better-auth's idToken branch of signIn.social. The server verifies it against Apple's keys with the app's bundle id
// as audience and checks the nonce, so a token minted for another request can't be replayed here.
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { Platform } from "react-native";

import { authClient } from "./client";

/**
 * True when this build ships the Apple button: iOS only, and only when EXPO_PUBLIC_APPLE_SIGNIN is on (the server
 * accepts Apple only once APPLE_CLIENT_ID/APPLE_CLIENT_SECRET are set, so the two flags go live together).
 */
export function appleSignInEnabled(): boolean {
  if (Platform.OS !== "ios") return false;
  const flag = (process.env.EXPO_PUBLIC_APPLE_SIGNIN ?? "").trim().toLowerCase();
  return flag === "1" || flag === "true";
}

/** Whether this device can sign in with Apple now: the build ships it and the device supports it. Never throws. */
export async function appleSignInAvailable(): Promise<boolean> {
  if (!appleSignInEnabled()) return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Whether to draw the Apple button: the flag is on and the device supports it (false until the check resolves). */
export function useAppleSignInAvailable(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!appleSignInEnabled()) return;
    let live = true;
    void appleSignInAvailable().then((ok) => {
      if (live) setAvailable(ok);
    });
    return () => {
      live = false;
    };
  }, []);
  return available;
}

export type AppleSignInResult = { status: "signed-in" } | { status: "cancelled" };

export const APPLE_FAILED = "Apple sign-in didn't finish. Try again.";

/** A fresh random nonce, hex-encoded (32 bytes). */
function randomNonce(): string {
  return Array.from(Crypto.getRandomBytes(32), (b) => b.toString(16).padStart(2, "0")).join("");
}

function isCancel(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "ERR_REQUEST_CANCELED";
}

/**
 * Runs the native Apple sheet, then signs in with the identity token. Apple gets the SHA-256 of a fresh nonce and
 * embeds it in the token; the server gets the raw nonce and compares its hash ("exact-or-sha256"). Resolves
 * "cancelled" when the person closes the sheet; throws with a readable message on any other failure.
 */
export async function signInWithApple(): Promise<AppleSignInResult> {
  const nonce = randomNonce();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);

  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
  } catch (e) {
    if (isCancel(e)) return { status: "cancelled" };
    throw new Error(APPLE_FAILED);
  }
  if (!credential.identityToken) throw new Error(APPLE_FAILED);

  // Apple shares the name (and email) only on the first sign-in for this app; pass it on so the account gets a name.
  const firstName = credential.fullName?.givenName ?? undefined;
  const lastName = credential.fullName?.familyName ?? undefined;
  const user =
    firstName || lastName || credential.email
      ? {
          ...(firstName || lastName ? { name: { firstName, lastName } } : {}),
          ...(credential.email ? { email: credential.email } : {}),
        }
      : undefined;

  const res = await authClient.signIn.social({
    provider: "apple",
    idToken: { token: credential.identityToken, nonce, ...(user ? { user } : {}) },
  });
  if (res.error) throw new Error(res.error.message || APPLE_FAILED);
  return { status: "signed-in" };
}
