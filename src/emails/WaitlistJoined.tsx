/**
 * The one email someone gets when they join the waitlist (src/lib/waitlist.ts sends it). A notification, not a
 * campaign: it confirms the address and shows what storelah is, nothing to click.
 *
 * Its look is the landing page's, not a new one: white, the wordmark, Manrope bold set tight in ink (#0a0a0a) with
 * ink-2/ink-3 for quieter lines, and the hero visual itself (public/email/waitlist-hero@2x.jpg, captured from the
 * landing hero: the phone with the real apps, the "Nasi lemak" and "Bench press" cards, the grid, the record orb).
 * The lines under it are the landing's own: "Say what you want to track." and "Apps within an app."
 * Built for email clients: one 560px column of tables, inline styles, absolute image URLs with alt text, Manrope as a
 * web font where the client allows it and the system font elsewhere. No dashes, no thanks. The footer's unsubscribe
 * link (PDPA) goes to /unsubscribe, which asks once before it acts.
 *
 * Preview: pnpm email:preview
 */
import { Body, Container, Font, Head, Heading, Html, Img, Link, Preview, Section, Text } from "react-email";

export const WAITLIST_SUBJECT = "Your storelah early access is confirmed";
const PREHEADER = "Your invite will arrive at this address when storelah opens.";
/** Images and links always point at the live site: a local or preview base URL would leave the images broken in the inbox. */
const SITE_URL = "https://www.storelah.com";
const SITE = "storelah.com";

/** The landing page's tokens (src/tokens.css, src/app/(marketing)/marketing.css). */
const C = { ink: "#0A0A0A", ink2: "#52525B", ink3: "#8B8B94" };
const FONT = 'Manrope, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const p = { margin: "0", fontFamily: FONT, fontSize: "15px", lineHeight: "24px", color: C.ink2, textAlign: "center" as const };

export function WaitlistJoinedEmail({ email, unsubscribeUrl }: { email: string; unsubscribeUrl: string }) {
  return (
    <Html lang="en">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <Font
          fontFamily="Manrope"
          fallbackFontFamily="Helvetica"
          webFont={{ url: "https://fonts.gstatic.com/s/manrope/v20/xn7gYHE41ni1AdIRggexSvfedN4.woff2", format: "woff2" }}
          fontWeight="200 800"
          fontStyle="normal"
        />
      </Head>
      <Preview>{PREHEADER}</Preview>
      <Body style={{ margin: 0, padding: "0", backgroundColor: "#FFFFFF", fontFamily: FONT }}>
        <Container style={{ width: "100%", maxWidth: "560px", backgroundColor: "#FFFFFF" }}>
          <Section style={{ padding: "40px 24px 0", textAlign: "center" }}>
            <Img src={`${SITE_URL}/brand/storelah-wordmark-email@2x.png`} width="120" height="24" alt="storelah" style={{ display: "block", margin: "0 auto", border: 0 }} />
            <Heading
              as="h1"
              style={{ margin: "36px 0 12px", fontFamily: FONT, fontSize: "34px", lineHeight: "36px", fontWeight: 700, letterSpacing: "-0.045em", color: C.ink, textAlign: "center" }}
            >
              Your early access is confirmed.
            </Heading>
            <Text style={p}>
              Your spot is held for <span style={{ color: C.ink, fontWeight: 600 }}>{email}</span>.
              <br />
              Your invite will arrive here when storelah opens.
            </Text>
          </Section>

          <Section style={{ padding: "32px 0 0" }}>
            <Img
              src={`${SITE_URL}/email/waitlist-hero@2x.jpg`}
              width="560"
              height="348"
              alt="storelah on a phone: your apps for spending, gym, car maintenance and invoices, with Nasi lemak RM 5.00 saved to Spending and Bench press 3 × 8 at 60 kg saved to Gym"
              style={{ display: "block", width: "100%", maxWidth: "560px", height: "auto", border: 0 }}
            />
          </Section>

          <Section style={{ padding: "32px 24px 0", textAlign: "center" }}>
            <Text style={{ ...p, fontSize: "22px", lineHeight: "26px", fontWeight: 700, letterSpacing: "-0.035em", color: C.ink }}>Say what you want to track.</Text>
            <Text style={{ ...p, fontSize: "22px", lineHeight: "26px", fontWeight: 700, letterSpacing: "-0.035em", color: C.ink3 }}>Apps within an app.</Text>
          </Section>

          <Section style={{ padding: "48px 24px 40px" }}>
            <Text style={{ ...p, fontSize: "12px", lineHeight: "18px", color: C.ink3 }}>
              You received this because {email} joined the waitlist at{" "}
              <Link href={SITE_URL} style={{ color: C.ink3, textDecoration: "underline" }}>
                {SITE}
              </Link>
              .
              <br />
              <Link href={unsubscribeUrl} style={{ color: C.ink3, textDecoration: "underline" }}>
                Unsubscribe
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/** The plain-text part, the same message line for line. */
export const waitlistJoinedText = (email: string, unsubscribeUrl: string) =>
  [
    "Your early access is confirmed.",
    `Your spot is held for ${email}. Your invite will arrive here when storelah opens.`,
    "Say what you want to track.\nApps within an app.",
    `You received this because ${email} joined the waitlist at ${SITE}.\nUnsubscribe: ${unsubscribeUrl}`,
  ].join("\n\n");
