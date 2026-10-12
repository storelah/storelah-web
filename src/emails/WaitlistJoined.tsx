/**
 * The one email someone gets when they join the waitlist (src/lib/waitlist.ts sends it).
 *
 * Built the way email clients need it: one 560px column of tables (React Email components), inline styles, the reader's
 * system font, the wordmark as an absolute PNG with alt text, and the product shown as live HTML (speech, the saved
 * result, app tiles) rather than a screenshot, so the message still reads with images blocked and stays mostly text.
 * Colours are the design system's: white, light grey surfaces, black ink, status green only for "saved".
 *
 * The copy does a confirmation's three jobs: confirm what was signed up for (the address itself), show what storelah
 * does, and say what happens next and how to reach us. No thanks, no questions for the reader, no dashes, no hype.
 *
 * Preview: pnpm email:preview
 */
import { Body, Button, Column, Container, Head, Heading, Html, Img, Link, Preview, Row, Section, Text } from "react-email";

export const WAITLIST_SUBJECT = "Your storelah early access is confirmed";
const PREHEADER = "Your invite will arrive at this address when storelah opens.";
/** Images and links always point at the live site: a local or preview base URL would leave the images broken in the inbox. */
const SITE_URL = "https://www.storelah.com";
const SITE = "storelah.com";

const C = { bg: "#FFFFFF", surface: "#F6F6F7", line: "#E5E5E8", ink: "#0A0A0A", ink2: "#52525B", ink3: "#8B8B94", ok: "#15803D", okTint: "#E8F5EC" };
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const p = { margin: "0", fontFamily: FONT, fontSize: "15px", lineHeight: "24px", color: C.ink2 };

const EXAMPLES = [
  { said: "Nasi lemak, RM 5, cash", saved: "Saved to Spending", detail: "RM 5.00 · Cash" },
  { said: "Bench press, 3 sets of 8 at 60 kg", saved: "Logged to Gym", detail: "3 × 8 · 60 kg" },
];
const APPS = [
  { name: "Spending", glyph: "💰", colour: "#FFF4D6" },
  { name: "Gym", glyph: "🏋️", colour: "#FDE4E4" },
  { name: "Car log", glyph: "🚗", colour: "#E4EEFD" },
  { name: "Invoices", glyph: "🧾", colour: "#EDE7FB" },
];
const STEPS = [
  { title: "Your spot is held", body: "Nothing else to do for now." },
  { title: "Your invite comes here", body: "One email with your link when storelah opens." },
  { title: "Starting credits", body: "Included for the first 1,000 people." },
];

export function WaitlistJoinedEmail({ email }: { email: string }) {
  return (
    <Html lang="en">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{PREHEADER}</Preview>
      <Body style={{ margin: 0, padding: "24px 12px", backgroundColor: C.surface, fontFamily: FONT }}>
        <Container style={{ width: "100%", maxWidth: "560px", backgroundColor: C.bg, border: `1px solid ${C.line}`, borderRadius: "20px" }}>
          <Section style={{ padding: "36px 32px 0" }}>
            <Img src={`${SITE_URL}/brand/storelah-wordmark-email@2x.png`} width="120" height="24" alt="storelah" style={{ display: "block", border: 0 }} />
            <Heading as="h1" style={{ margin: "32px 0 12px", fontFamily: FONT, fontSize: "26px", lineHeight: "32px", fontWeight: 600, color: C.ink }}>
              Your early access is confirmed
            </Heading>
            <Text style={p}>
              Your spot is held for <span style={{ color: C.ink, fontWeight: 600 }}>{email}</span>. When storelah opens, your invite will arrive at this
              address.
            </Text>
          </Section>

          {/* What storelah does, shown rather than described. */}
          <Section style={{ padding: "28px 32px 0" }}>
            <Section style={{ backgroundColor: C.surface, borderRadius: "20px", padding: "20px" }}>
              <Text style={{ ...p, fontSize: "11px", lineHeight: "16px", letterSpacing: "0.08em", textTransform: "uppercase", color: C.ink3, margin: "0 0 12px" }}>
                You say it, storelah keeps it
              </Text>
              {EXAMPLES.map((e, i) => (
                <Section key={e.said} style={{ margin: i ? "12px 0 0" : "0" }}>
                  <Text style={{ ...p, margin: 0 }}>
                    <span style={{ display: "inline-block", backgroundColor: C.bg, border: `1px solid ${C.line}`, borderRadius: "14px", padding: "8px 14px", color: C.ink }}>
                      &ldquo;{e.said}&rdquo;
                    </span>
                  </Text>
                  <Text style={{ ...p, fontSize: "13px", lineHeight: "20px", margin: "8px 0 0" }}>
                    <span style={{ display: "inline-block", backgroundColor: C.okTint, color: C.ok, borderRadius: "999px", padding: "3px 10px", fontWeight: 600 }}>
                      ✓ {e.saved}
                    </span>
                    <span style={{ color: C.ink3 }}>&nbsp;&nbsp;{e.detail}</span>
                  </Text>
                </Section>
              ))}
              <Row style={{ marginTop: "20px" }}>
                {APPS.map((a) => (
                  <Column key={a.name} align="center" style={{ width: "25%", verticalAlign: "top" }}>
                    <div
                      style={{ width: "48px", height: "48px", lineHeight: "48px", margin: "0 auto", borderRadius: "12px", backgroundColor: a.colour, fontSize: "24px", textAlign: "center" }}
                    >
                      {a.glyph}
                    </div>
                    <Text style={{ ...p, fontSize: "12px", lineHeight: "16px", color: C.ink, margin: "6px 0 0", textAlign: "center" }}>{a.name}</Text>
                  </Column>
                ))}
              </Row>
              <Text style={{ ...p, fontSize: "13px", lineHeight: "20px", color: C.ink3, margin: "14px 0 0", textAlign: "center" }}>
                Everything you track gets its own app.
              </Text>
            </Section>
          </Section>

          <Section style={{ padding: "28px 32px 0" }}>
            <Text style={{ ...p, fontSize: "16px", fontWeight: 600, color: C.ink, margin: "0 0 14px" }}>What happens next</Text>
            {STEPS.map((s, i) => (
              <Row key={s.title} style={{ marginBottom: i < STEPS.length - 1 ? "14px" : "0" }}>
                <Column style={{ width: "36px", verticalAlign: "top" }}>
                  <div
                    style={{ width: "24px", height: "24px", lineHeight: "24px", borderRadius: "999px", backgroundColor: C.surface, color: C.ink, fontFamily: FONT, fontSize: "12px", fontWeight: 600, textAlign: "center" }}
                  >
                    {i + 1}
                  </div>
                </Column>
                <Column style={{ verticalAlign: "top" }}>
                  <Text style={{ ...p, color: C.ink, fontWeight: 600, margin: 0 }}>{s.title}</Text>
                  <Text style={{ ...p, fontSize: "14px", lineHeight: "20px", margin: 0 }}>{s.body}</Text>
                </Column>
              </Row>
            ))}
          </Section>

          <Section style={{ padding: "28px 32px 36px" }}>
            <Button
              href={SITE_URL}
              style={{ display: "inline-block", backgroundColor: C.ink, color: "#FFFFFF", borderRadius: "999px", padding: "12px 22px", fontFamily: FONT, fontSize: "14px", fontWeight: 600, textDecoration: "none" }}
            >
              Visit storelah.com
            </Button>
            <Text style={{ ...p, fontSize: "14px", lineHeight: "22px", margin: "24px 0 0" }}>Questions? Reply to this email. It reaches the team directly.</Text>
            <Text style={{ ...p, fontSize: "14px", lineHeight: "22px", color: C.ink, margin: "12px 0 0" }}>The storelah team</Text>
          </Section>
        </Container>

        <Container style={{ width: "100%", maxWidth: "560px" }}>
          <Text style={{ ...p, fontSize: "12px", lineHeight: "18px", color: C.ink3, textAlign: "center", margin: "20px 24px 0" }}>
            storelah · Made in Malaysia
            <br />
            You received this because {email} was entered at{" "}
            <Link href={SITE_URL} style={{ color: C.ink3, textDecoration: "underline" }}>
              {SITE}
            </Link>
            . If that was not you, ignore this email and you will not hear from us.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

/** The plain-text part, the same message line for line. */
export const waitlistJoinedText = (email: string) =>
  [
    "Your early access is confirmed",
    `Your spot is held for ${email}. When storelah opens, your invite will arrive at this address.`,
    ["You say it, storelah keeps it:", ...EXAMPLES.map((e) => `"${e.said}"  ->  ${e.saved} (${e.detail})`), "Everything you track gets its own app."].join("\n"),
    ["What happens next:", ...STEPS.map((s, i) => `${i + 1}. ${s.title}. ${s.body}`)].join("\n"),
    `Visit ${SITE_URL}`,
    "Questions? Reply to this email. It reaches the team directly.",
    "The storelah team",
    `You received this because ${email} was entered at ${SITE}. If that was not you, ignore this email and you will not hear from us.`,
  ].join("\n\n");
