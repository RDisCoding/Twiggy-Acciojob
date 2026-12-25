import Link from "next/link";
import type { SVGProps } from "react";

/** The Twiggy mark: a genie in a warm gradient tile. */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <span
      className="bg-brand inline-flex shrink-0 items-center justify-center rounded-[30%] shadow-[0_4px_14px_rgb(240_83_42/0.35)]"
      style={{ width: size, height: size, fontSize: size * 0.56 }}
      aria-hidden
    >
      🧞
    </span>
  );
}

export function Logo({ href = "/", sub = "Genie" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5" aria-label="Twiggy home">
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-extrabold tracking-tight">Twiggy</span>
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">{sub}</span>
      </span>
    </Link>
  );
}

/** Genie's avatar next to its messages. */
export function GenieAvatar() {
  return (
    <span className="bg-brand flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base shadow-sm" aria-hidden>
      🧞
    </span>
  );
}

type IconProps = SVGProps<SVGSVGElement>;
const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const Icon = {
  Plus: (p: IconProps) => (<svg {...base} {...p}><path d="M12 5v14M5 12h14" /></svg>),
  Cart: (p: IconProps) => (<svg {...base} {...p}><circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" /><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.8a2 2 0 0 0 2-1.5L21 8H6.2" /></svg>),
  Settings: (p: IconProps) => (<svg {...base} {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>),
  Logout: (p: IconProps) => (<svg {...base} {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>),
  Send: (p: IconProps) => (<svg {...base} {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>),
  Stop: (p: IconProps) => (<svg {...base} {...p}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" /></svg>),
  Mic: (p: IconProps) => (<svg {...base} {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>),
  Speaker: (p: IconProps) => (<svg {...base} {...p}><path d="M11 5 6 9H3v6h3l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>),
  Close: (p: IconProps) => (<svg {...base} {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>),
  Shield: (p: IconProps) => (<svg {...base} {...p}><path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></svg>),
  Pin: (p: IconProps) => (<svg {...base} {...p}><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="9" r="2.5" /></svg>),
  Back: (p: IconProps) => (<svg {...base} {...p}><path d="M15 18l-6-6 6-6" /></svg>),
  Check: (p: IconProps) => (<svg {...base} {...p}><path d="M20 6 9 17l-5-5" /></svg>),
};
