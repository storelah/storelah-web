"use client";

import { useState } from "react";
import { Button } from "@/components/ui";

/** Copies a payload section as text; says so for a moment. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 px-3 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard blocked (insecure origin): nothing to do but leave the text selectable.
        }
      }}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}
