/**
 * "You're on the storelah waitlist": the one email someone gets when they join (src/lib/waitlist.ts sends it).
 *
 * Built for email clients, not browsers: React Email renders tables with inline styles, a 560px column, no web fonts
 * (Manrope if the reader has it, else the system font), and the wordmark as a hosted PNG (no SVG: Gmail and Outlook
 * drop it). The PNG has a white background, so it stays readable when a client darkens the email. Light only
 * (color-scheme), one blue accent. Keep the copy short: it is a receipt with a human voice, not a newsletter.
 *
 * Preview: pnpm email:preview
 */
import { Body, Container, Head, Heading, Html, Img, Link, Preview, Section, Text } from "react-email";

export const WAITLIST_SUBJECT = "You're on the storelah waitlist";
const PREHEADER = "We'll email you when it's ready.";
const SITE = "storelah.com";

const INK = "#0B0D12";
const BODY_TEXT = "#3A3F4B";
const MUTED = "#8A8F99";
const ACCENT = "#2F5BEA";
const PAGE = "#F4F5F7";
const CARD = "#FFFFFF";
const FONT = 'Manrope, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

const text = { margin: "0 0 16px", fontFamily: FONT, fontSize: "16px", lineHeight: "26px", color: BODY_TEXT };

/** `baseUrl`: the app's public origin, for the wordmark (an email cannot load a relative path). */
export function WaitlistJoinedEmail({ baseUrl }: { baseUrl: string }) {
  const logo = `${baseUrl.replace(/\/$/, "")}/brand/storelah-wordmark-email@2x.png`;
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{PREHEADER}</Preview>
      <Body style={{ margin: 0, padding: "32px 12px", backgroundColor: PAGE, fontFamily: FONT }}>
        <Container style={{ maxWidth: "560px", width: "100%", margin: "0 auto", backgroundColor: CARD, borderRadius: "16px", border: "1px solid #E7E9EE" }}>
          <Section style={{ padding: "40px 40px 32px" }}>
            <Img src={logo} width="140" height="28" alt="storelah" style={{ display: "block", border: 0, outline: "none", height: "28px", width: "140px" }} />
            {/* The one accent: a short blue rule. A table cell, because Outlook ignores the height of a div. */}
            <table role="presentation" cellPadding={0} cellSpacing={0} border={0} style={{ margin: "32px 0 20px" }}>
              <tbody>
                <tr>
                  <td style={{ height: "3px", width: "32px", backgroundColor: ACCENT, borderRadius: "2px", fontSize: 0, lineHeight: 0 }}>&nbsp;</td>
                </tr>
              </tbody>
            </table>
            <Heading as="h1" style={{ margin: "0 0 16px", fontFamily: FONT, fontSize: "26px", lineHeight: "32px", fontWeight: 600, letterSpacing: "-0.02em", color: INK }}>
              You&rsquo;re in.
            </Heading>
            <Text style={text}>
              Thanks for joining the storelah waitlist. We&rsquo;ll send one email when it&rsquo;s ready for you &mdash; the first 1,000 people get free credits.
            </Text>
            <Text style={text}>Curious what you&rsquo;d track first? Just reply &mdash; we read every email.</Text>
            <Text style={{ ...text, margin: "24px 0 0", color: INK }}>&mdash; the storelah team</Text>
          </Section>
        </Container>
        <Container style={{ maxWidth: "560px", width: "100%", margin: "0 auto" }}>
          <Text style={{ margin: "20px 0 0", padding: "0 40px", fontFamily: FONT, fontSize: "12px", lineHeight: "18px", color: MUTED, textAlign: "center" }}>
            You&rsquo;re getting this because you joined at{" "}
            <Link href={`https://${SITE}`} style={{ color: ACCENT, textDecoration: "none" }}>
              {SITE}
            </Link>
            .
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

/** The plain-text part, written by hand so it reads like a note, not a stripped page. */
export const waitlistJoinedText = () =>
  [
    "You're in.",
    "",
    "Thanks for joining the storelah waitlist. We'll send one email when it's ready for you — the first 1,000 people get free credits.",
    "",
    "Curious what you'd track first? Just reply — we read every email.",
    "",
    "— the storelah team",
    "",
    "--",
    `You're getting this because you joined at ${SITE}.`,
  ].join("\n");
