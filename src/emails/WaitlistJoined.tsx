/**
 * The one email someone gets when they join the waitlist (src/lib/waitlist.ts sends it).
 *
 * Deliberately written and laid out like a short personal note, not a designed newsletter: plain text on white, left
 * aligned, the reader's own system font, no card, no background, no images, no accent rules, one link. Gmail sorts
 * designed, image-led mail into Promotions; a plain note from a person has the best chance of landing in Primary.
 * Keep it short and literal: say what happens next, ask one real question, sign off. No dashes, no hype.
 *
 * Preview: pnpm email:preview
 */
import { Body, Head, Html, Link, Preview, Text } from "react-email";

export const WAITLIST_SUBJECT = "Thanks for signing up for storelah";
const PREHEADER = "We'll email you when your early access is ready.";
const SITE = "storelah.com";

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const text = { margin: "0 0 14px", fontFamily: FONT, fontSize: "15px", lineHeight: "22px", color: "#1F2328" };

export function WaitlistJoinedEmail() {
  return (
    <Html lang="en">
      <Head />
      <Preview>{PREHEADER}</Preview>
      <Body style={{ margin: 0, padding: "16px", backgroundColor: "#FFFFFF", fontFamily: FONT }}>
        <div style={{ maxWidth: "560px" }}>
          <Text style={text}>Hi,</Text>
          <Text style={text}>Thanks for signing up for storelah. We&rsquo;ll email you as soon as your early access is ready.</Text>
          <Text style={text}>
            One question: what would you like to keep track of first? Reply with a sentence and we&rsquo;ll make sure storelah
            handles it well.
          </Text>
          <Text style={{ ...text, margin: "0" }}>Thanks,</Text>
          <Text style={{ ...text, margin: "0 0 28px" }}>The storelah team</Text>
          <Text style={{ ...text, margin: "0", fontSize: "12px", lineHeight: "18px", color: "#6E7781" }}>
            You signed up at{" "}
            <Link href={`https://${SITE}`} style={{ color: "#6E7781", textDecoration: "underline" }}>
              {SITE}
            </Link>
            .
          </Text>
        </div>
      </Body>
    </Html>
  );
}

/** The plain-text part, written by hand so it reads like a note, not a stripped page. */
export const waitlistJoinedText = () =>
  [
    "Hi,",
    "",
    "Thanks for signing up for storelah. We'll email you as soon as your early access is ready.",
    "",
    "One question: what would you like to keep track of first? Reply with a sentence and we'll make sure storelah handles it well.",
    "",
    "Thanks,",
    "The storelah team",
    "",
    `You signed up at ${SITE}.`,
  ].join("\n");
