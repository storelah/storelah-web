"use client";

/**
 * A template looked at from the Build page before it is chosen: the same overview as its own page (TemplateOverview,
 * drawn on the server and handed in), in a Vaul sheet over the page, so the person never leaves Build. A bottom sheet
 * on a phone (at most 92dvh, the middle scrolls), a panel from the right from sm up, as wide as the page itself so the
 * overview lays out as it does there. Its foot holds the two ways on: "Use this template" (picked, back to Build's
 * Create app / Customise) and "Customise" (picked, straight to the prompt bar), or the notice on a template only setup
 * can start. It is open while the Build page's URL says `?preview=<slug>`, so back and forward open and close it
 * (BuildPrompt).
 */
import type { ReactNode } from "react";
import { Drawer } from "vaul";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Button, cx } from "@/components/ui";
import type { TemplateChoice } from "@/components/BuildPrompt";
import { usePhone } from "@/lib/use-phone";
import { SetupNotice } from "./SetupNotice";

/** undefined: loading; null: not available to this reader; "error": the load failed (it can be retried). */
export type SheetContent = { choice: TemplateChoice; setup: boolean; overview: ReactNode } | null | "error" | undefined;

export function TemplatePreviewSheet({
  open,
  name,
  content,
  onClose,
  onUse,
  onCustomise,
  onRetry,
  onCloseAutoFocus,
}: {
  open: boolean;
  /** The template's name while its overview loads (from the grid's card), if known. */
  name?: string;
  content: SheetContent;
  onClose: () => void;
  onUse: (choice: TemplateChoice) => void;
  onCustomise: (choice: TemplateChoice) => void;
  /** Loads the overview again after a failed load. */
  onRetry: () => void;
  /** Where focus goes once the sheet has closed (Vaul's default returns it to the card that opened it). */
  onCloseAutoFocus?: (e: Event) => void;
}) {
  const phone = usePhone();
  const ready = content && content !== "error" ? content.choice : null;
  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && onClose()} direction={phone ? "bottom" : "right"}>
      <Drawer.Portal>
        {/* Above the record button (z-50). */}
        <Drawer.Overlay className="fixed inset-0 z-[80] bg-ink/25 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className={cx(
            "fixed z-[80] flex flex-col bg-bg outline-none",
            phone
              ? "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-[var(--radius-xl)] border border-b-0 border-line"
              : "inset-y-0 right-0 w-[min(1040px,94vw)] border-l border-line",
          )}
        >
          {phone && <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />}
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-3 sm:px-8 sm:pt-6">
            <Drawer.Title className="text-xs font-medium text-ink-3">{name ? `Template · ${name}` : "Template"}</Drawer.Title>
            <Drawer.Close
              aria-label="Close"
              className="-mr-2 flex h-9 w-9 items-center justify-center rounded-full text-ink-3 transition outline-none hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.8} />
            </Drawer.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-4 sm:px-8">
            {content === undefined ? (
              <div aria-busy className="space-y-6">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 animate-pulse rounded-[var(--radius-md)] bg-surface" />
                  {name ? <p className="text-3xl font-normal tracking-tight text-ink sm:text-4xl">{name}</p> : <div className="h-8 w-48 animate-pulse rounded-full bg-surface" />}
                </div>
                <div className="h-28 animate-pulse rounded-[var(--radius-lg)] bg-surface" />
                <div className="aspect-[16/10] animate-pulse rounded-[var(--radius-lg)] bg-surface" />
              </div>
            ) : content === null ? (
              <p className="text-sm text-ink-2">This template is not available. Pick another one.</p>
            ) : content === "error" ? (
              <div className="space-y-3">
                <p className="text-sm text-ink-2">This template could not be loaded.</p>
                <Button variant="secondary" size="sm" onClick={onRetry}>
                  Try again
                </Button>
              </div>
            ) : (
              content.overview
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 border-t border-line px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-6">
            {content && content !== "error" && content.setup ? (
              <SetupNotice />
            ) : (
              <>
                <Button size="lg" disabled={!ready} onClick={() => ready && onUse(ready)}>
                  Use this template
                </Button>
                <Button size="lg" variant="secondary" disabled={!ready} onClick={() => ready && onCustomise(ready)}>
                  Customise
                </Button>
              </>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
