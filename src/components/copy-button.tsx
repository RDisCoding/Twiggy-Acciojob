"use client";

import { useState } from "react";
import { Icon } from "./brand";

export function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] transition-colors duration-300 ${className}`}
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
      aria-label={copied ? "Copied" : "Copy to clipboard"}
    >
      {copied ? <Icon.Check width={12} height={12} strokeWidth={2.5} /> : <Icon.Copy width={12} height={12} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
