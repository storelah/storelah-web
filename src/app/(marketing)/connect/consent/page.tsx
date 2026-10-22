import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PRERELEASE_MESSAGE } from "@storelah/shared/api/errors";
import { ConnectShell, ConnectText, ConnectTitle } from "@/components/connect/ConnectShell";
import { ConsentButtons } from "@/components/connect/ConsentButtons";
import { getAccess } from "@/lib/access";
import { describeClient, param, rawQuery, scopeLines, signedQueryValid } from "@/lib/mcp/connect";

export const metadata: Metadata = { title: "Allow access · storelah", robots: { index: false, follow: false } };

/**
 * The MCP plugin's consentPage (src/lib/auth.ts): once signed in, the person allows (or not) an AI app to use their
 * data. The query is checked here, server side, before anything is shown (a forged or expired one shows nothing to
 * allow); Allow and Cancel send it back to POST /api/auth/oauth2/consent, which checks it again. Public like /connect
 * (the (marketing) group, outside the proxy's matcher) so it never bounces to the landing page; it needs a session,
 * and the pre-release gate applies here: someone signed in without the code is told so, with the app's own message,
 * and can only cancel. An admin viewing another account cannot allow anything as that account.
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = rawQuery(params);
  if (!(await signedQueryValid(query))) {
    return (
      <ConnectShell>
        <ConnectTitle>This link has expired.</ConnectTitle>
        <ConnectText>Start connecting again from your AI app.</ConnectText>
      </ConnectShell>
    );
  }

  const access = await getAccess();
  if (!access.signedIn) redirect(`/connect?${query}`);

  const client = await describeClient(param(params, "client_id") ?? "", param(params, "redirect_uri"));
  const refusal = access.simulation ? "Exit the simulated account first." : access.admitted ? null : PRERELEASE_MESSAGE;
  if (refusal) {
    return (
      <ConnectShell>
        <ConnectTitle>{client.name} can’t connect yet.</ConnectTitle>
        <ConnectText>{refusal}</ConnectText>
        <ConsentButtons oauthQuery={query} allow={false} />
      </ConnectShell>
    );
  }

  return (
    <ConnectShell>
      <ConnectTitle>Allow {client.name} to use your storelah data?</ConnectTitle>
      <ConnectText>
        {client.host ? <>Asked by {client.host}. </> : null}
        Signed in as {access.email}.
      </ConnectText>
      <ul className="mt-6 w-full space-y-2 text-left">
        {scopeLines(param(params, "scope")).map((line) => (
          <li key={line} className="rounded-[var(--radius-lg)] border border-line px-4 py-3 text-[15px] text-ink">
            {line}
          </li>
        ))}
      </ul>
      {client.redirectHost ? <p className="mt-4 text-[13px] text-ink-2">You’ll be sent back to {client.redirectHost}.</p> : null}
      <ConsentButtons oauthQuery={query} />
    </ConnectShell>
  );
}
