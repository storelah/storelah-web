/**
 * The words of the AI processing consent screen, which the web (src/components/auth/ConsentGate.tsx) shows. The Expo
 * app has no consent screen: Sign in's footnote ("By continuing, you agree to the Privacy Policy.") is its consent, and
 * Continue records it (apps/mobile/src/lib/consent.ts). Who processes what, by kind and job, with no vendor named
 * (02-FEATURE-PARITY.md "AI consent"). Keep in step with the privacy policy (src/app/(marketing)/privacy/page.tsx);
 * which company does each job is in docs/agents/working-notes.md.
 */

export const CONSENT_INTRO =
  "Storelah sends what you record and type to these outside AI services to do its work, only once you agree. They process it for Storelah only.";

export const CONSENT_PROCESSORS = [
  { name: "An AI speech-to-text service", does: "turns your voice recordings into text." },
  { name: "An AI language service", does: "reads what you said to fill in entries." },
  { name: "An AI routing service", does: "decides which app and table an entry belongs in." },
] as const;
