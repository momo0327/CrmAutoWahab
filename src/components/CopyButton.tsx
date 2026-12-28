import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

/** Copies a text and shows a check mark for a moment. `sm` fits inside a line of text. */
export function CopyButton({ text, size = "md" }: { text: string; size?: "sm" | "md" }) {
  const [copied, setCopied] = useState(false);

  async function copy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy");
    }
  }

  const icon = size === "sm" ? "size-3" : "size-3.5";
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy"
      aria-label={`Copy ${text}`}
      className={`shrink-0 rounded text-muted-foreground hover:text-foreground transition-colors ${
        size === "sm" ? "p-0.5" : "size-7 inline-flex items-center justify-center hover:bg-muted"
      }`}
    >
      {copied ? <Check className={`${icon} ${size === "md" ? "text-success" : ""}`} /> : <Copy className={icon} />}
    </button>
  );
}
