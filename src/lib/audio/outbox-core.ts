// The capture outbox's rules live in the shared package (the Expo outbox follows them too); this path stays for the web importers.
// public/capture-sw.js still mirrors the few rules it needs; keep them in step.
export * from "@storelah/shared/capture/outbox-core";
