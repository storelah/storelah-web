/**
 * Local date and time in a time zone now live in the shared package (packages/shared/src/clock.ts), so the Expo app's
 * entry inputs read and write wall-clock times the same way. Re-exported here so the web and agent imports stay as they were.
 */
export * from "@storelah/shared/clock";
