import { SETUP_NEEDED_WEB_REASON } from "@storelah/shared/templates/spec";

/** In place of Use and Customise on a template only setup can start: the web has no setup (design decision 1). */
export function SetupNotice() {
  return (
    <p data-testid="template-setup-notice" className="surface-muted px-4 py-3 text-sm text-ink-2">
      {SETUP_NEEDED_WEB_REASON}
    </p>
  );
}
