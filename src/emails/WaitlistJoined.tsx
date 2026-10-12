/**
 * The one email someone gets when they join the waitlist (src/lib/waitlist.ts sends it).
 *
 * Deliberately written and laid out like a short personal note, not a designed newsletter: plain text on white, left
 * aligned, the reader's own system font, no card, no background, no images, no accent rules, one link. Gmail sorts
 * designed, image-led mail into Promotions; a plain note from a person has the best chance of landing in Primary.
 * It does the three jobs a confirmation has: confirm what they signed up for, remind them what storelah does in one
 * concrete example, and say exactly what happens next and how to reach us. No thanks, no questions for the reader to
 * answer, no dashes, no hype. The footer says why they got it and what to do if it was not them.
 *
 * Preview: pnpm email:preview
 */
import { Body, Head, Html, Link, Preview, Text } from "react-email";

export const WAITLIST_SUBJECT = "Your storelah early access is confirmed";
const PREHEADER = "We'll send your invite to this address when storelah opens.";
const SITE = "storelah.com";

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const text = { margin: "0 0 14px", fontFamily: FONT, fontSize: "15px", lineHeight: "22px", color: "#1F2328" };

const LINES = {
  confirm: "Your spot for storelah early access is confirmed for this email address.",
  what: "storelah keeps track of anything you tell it. Say \u201cnasi lemak, RM 5, cash\u201d and it is saved to your spending. Say \u201cbench press, 3 sets of 8 at 60 kg\u201d and it is logged to your workouts.",
  next: "When storelah opens, we will send one email to this address with your invite. The first 1,000 people get starting credits.",
  reply: "If you have a question before then, reply to this email. It comes straight to the team.",
  signoff: "The storelah team",
  footer: "You received this because this address was entered at storelah.com. If that was not you, ignore this email and you will not hear from us.",
};

export function WaitlistJoinedEmail() {
  return (
    <Html lang="en">
      <Head />
      <Preview>{PREHEADER}</Preview>
      <Body style={{ margin: 0, padding: "16px", backgroundColor: "#FFFFFF", fontFamily: FONT }}>
        <div style={{ maxWidth: "560px" }}>
          <Text style={text}>Hi,</Text>
          <Text style={text}>{LINES.confirm}</Text>
          <Text style={text}>{LINES.what}</Text>
          <Text style={text}>{LINES.next}</Text>
          <Text style={text}>{LINES.reply}</Text>
          <Text style={{ ...text, margin: "0 0 28px" }}>{LINES.signoff}</Text>
          <Text style={{ ...text, margin: "0", fontSize: "12px", lineHeight: "18px", color: "#6E7781" }}>
            You received this because this address was entered at{" "}
            <Link href={`https://${SITE}`} style={{ color: "#6E7781", textDecoration: "underline" }}>
              {SITE}
            </Link>
            . If that was not you, ignore this email and you will not hear from us.
          </Text>
        </div>
      </Body>
    </Html>
  );
}

/** The plain-text part, the same note line for line. */
export const waitlistJoinedText = () =>
  ["Hi,", LINES.confirm, LINES.what, LINES.next, LINES.reply, LINES.signoff, LINES.footer].join("\n\n");
