import Link from "next/link";
import type { SVGProps } from "react";

/** The Twiggy mark: a two-leaf sprout. */
export function Sprout(p: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...p}>
      <path d="M12 20C8.6 16.2 8.6 10.6 12 6.6c3.4 4 3.4 9.6 0 13.4z" transform="rotate(-34 12 20)" />
      <path d="M12 20C8.6 16.2 8.6 10.6 12 6.6c3.4 4 3.4 9.6 0 13.4z" transform="rotate(34 12 20)" opacity=".55" />
    </svg>
  );
}

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <Sprout width={size * 0.62} height={size * 0.62} />
    </span>
  );
}

export function Logo({ href = "/", sub }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="group flex items-center gap-2" aria-label="Twiggy home">
      <span className="transition-transform duration-500 ease-[var(--ease-out)] group-hover:rotate-[-14deg]">
        <LogoMark />
      </span>
      <span className="font-display text-[1.6rem] leading-none tracking-tight">twiggy</span>
      {sub && <span className="eyebrow mt-1 hidden sm:inline">{sub}</span>}
    </Link>
  );
}

/** Genie's mark next to its messages. A turmeric ring orbits it while Genie is working. */
export function GenieAvatar({ thinking = false, size = 28 }: { thinking?: boolean; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden>
      {thinking && (
        <span
          className="absolute -inset-[3px] animate-spin rounded-full [animation-duration:1.4s]"
          style={{
            background: "conic-gradient(from 0deg, transparent 0 55%, var(--accent) 100%)",
            WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))",
            mask: "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))",
          }}
        />
      )}
      <span className="relative flex h-full w-full items-center justify-center rounded-full bg-inverse text-inverse-fg">
        <Sprout width={size * 0.58} height={size * 0.58} />
      </span>
    </span>
  );
}

type IconProps = SVGProps<SVGSVGElement>;
const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const Icon = {
  Plus: (p: IconProps) => (<svg {...base} {...p}><path d="M12 5v14M5 12h14" /></svg>),
  Cart: (p: IconProps) => (<svg {...base} {...p}><path d="M5 8h14l-1.2 11.1a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9L5 8z" /><path d="M9 10V7a3 3 0 0 1 6 0v3" /></svg>),
  Settings: (p: IconProps) => (<svg {...base} {...p}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>),
  Logout: (p: IconProps) => (<svg {...base} {...p}><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" /></svg>),
  Send: (p: IconProps) => (<svg {...base} {...p}><path d="M12 19V5M6 11l6-6 6 6" /></svg>),
  Arrow: (p: IconProps) => (<svg {...base} {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>),
  ArrowUpRight: (p: IconProps) => (<svg {...base} {...p}><path d="M7 17 17 7M8 7h9v9" /></svg>),
  Stop: (p: IconProps) => (<svg {...base} {...p}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /></svg>),
  Mic: (p: IconProps) => (<svg {...base} {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>),
  Speaker: (p: IconProps) => (<svg {...base} {...p}><path d="M11 5 6 9H3v6h3l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>),
  Close: (p: IconProps) => (<svg {...base} {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>),
  Shield: (p: IconProps) => (<svg {...base} {...p}><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6L12 3z" /><path d="m9 12 2 2 4-4" /></svg>),
  Pin: (p: IconProps) => (<svg {...base} {...p}><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="9" r="2.5" /></svg>),
  Back: (p: IconProps) => (<svg {...base} {...p}><path d="M19 12H5M11 18l-6-6 6-6" /></svg>),
  Check: (p: IconProps) => (<svg {...base} {...p}><path d="M20 6 9 17l-5-5" /></svg>),
  Clock: (p: IconProps) => (<svg {...base} {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>),
  Chevron: (p: IconProps) => (<svg {...base} {...p}><path d="m9 6 6 6-6 6" /></svg>),
  Copy: (p: IconProps) => (<svg {...base} {...p}><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></svg>),
};
