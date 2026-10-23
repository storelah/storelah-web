import type { Metadata } from "next";
import { headers } from "next/headers";
import { ConnectShell, ConnectText, ConnectTitle } from "@/components/connect/ConnectShell";
import { buttonClass } from "@/components/ui";
import { ConnectSignIn } from "@/components/connect/ConnectSignIn";
import { auth } from "@/lib/auth";
import { describeClient, param, rawQuery, signedQueryValid } from "@/lib/mcp/connect";

export const metadata: Metadata = { title: "Connect · storelah", robots: { index: false, follow: false } };

/** The signature's own parameters, and `prompt`: what is left is the AI app's original authorization request. */
const SIGNATURE_PARAMS = ["sig", "exp", "ba_iat", "ba_param", "ba_pl", "prompt"];

/**
 * Where an AI app (Claude, ChatGPT, Cursor…) sends someone who is not signed in while it connects: the MCP plugin's
 * loginPage (src/lib/auth.ts), with the authorization request signed in the query. Public, like the landing page: it
 * lives in the (marketing) group, outside the (app) layout's member gate and the proxy's matcher, because the person
 * may have no session yet. The pre-release gate is applied one step later, on the consent page, where the person is
 * known. Someone already signed in can go on as themselves, unless the AI app asked for a fresh sign-in (prompt=login,
 * max_age): then only signing in again goes on.
 */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = rawQuery(params);
  if (!(await signedQueryValid(query))) return <Expired />;

  const clientId = param(params, "client_id") ?? "";
  const client = await describeClient(clientId, param(params, "redirect_uri"));
  const session = await auth.api.getSession({ headers: await headers() });
  const resume = new URLSearchParams(query);
  for (const p of SIGNATURE_PARAMS) resume.delete(p);
  // prompt=login, or max_age (the session is older than the AI app allows): the app asked for a fresh sign-in, so the
  // current session cannot be carried on. A new Google sign-in with the signed query does it: Better Auth's after-sign-in
  // hook then drops prompt=login and, the session being newer than the request, max_age, and authorizes once
  // (src/lib/connect-auth-client.ts). Carrying on as the old session would only bring the person back here.
  const prompts = (param(params, "prompt") ?? "").split(" ");
  const freshSignIn = prompts.includes("login") || params.max_age !== undefined;

  return (
    <ConnectShell>
      <ConnectTitle>Sign in to connect {client.name}</ConnectTitle>
      <ConnectText>
        {client.host ? `${client.name} (${client.host})` : client.name} wants to use your storelah data. Sign in first; you choose what it may do next.
      </ConnectText>
      {session && freshSignIn ? (
        <>
          <ConnectText>
            You are signed in as {session.user.email}. {client.name} asks you to sign in again.
          </ConnectText>
          <ConnectSignIn retryHref={`/connect?${query}`} />
        </>
      ) : session ? (
        // A plain link (an API route, a full navigation), drawn as the primary Button.
        <a href={`/api/auth/oauth2/authorize?${resume.toString()}`} className={buttonClass("primary", "lg", "mt-8 w-full")}>
          Continue as {session.user.name || session.user.email}
        </a>
      ) : (
        <ConnectSignIn retryHref={`/connect?${query}`} />
      )}
    </ConnectShell>
  );
}

function Expired() {
  return (
    <ConnectShell>
      <ConnectTitle>This link has expired.</ConnectTitle>
      <ConnectText>Start connecting again from your AI app.</ConnectText>
    </ConnectShell>
  );
}
