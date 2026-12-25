"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { GenieAvatar, Icon, Logo } from "@/components/brand";
import { asToolPart, PreviewCard, TextPart, ToolTrace, toolError, type PreviewState, type ToolPart } from "./message-parts";
import { CartPanel, OrderTracker } from "./side-panel";
import { listen, onVoicesChanged, speak, speechSupported, stopSpeaking, voicesFor } from "./voice";
import { ALLERGEN_LABEL, DIET_LABEL, rupees, type CartView, type GenieProfile, type MessageMeta, type Preview, type Usual } from "./types";

const CART_TOOLS = new Set(["add_to_cart", "update_cart_item", "clear_cart", "view_cart", "place_order", "preview_order"]);
const CART_CHANGING = new Set(["add_to_cart", "update_cart_item", "clear_cart"]);

type Lang = "en-IN" | "hi-IN";
const VOICE_SAMPLE: Record<Lang, string> = {
  "en-IN": "Hi! I'm Genie. What would you like to eat today?",
  "hi-IN": "नमस्ते! मैं जिनी हूँ। आज क्या खाना चाहेंगे?",
};

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

/** localStorage can throw (private windows, blocked storage); preferences are only a convenience. */
const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

function friendlyError(e: Error | undefined): string {
  if (!e) return "";
  try {
    const parsed = JSON.parse(e.message);
    const err = parsed?.error;
    if (err?.code === "LLM_NOT_CONFIGURED") return "Genie's language model isn't configured on the server yet (missing API key).";
    if (err?.code === "RATE_LIMITED") return "You're sending messages too quickly. Wait a few seconds and try again.";
    if (err?.message) return err.message;
  } catch {
    /* not JSON */
  }
  return "Genie couldn't reply just now. Please try again.";
}

function istHour(): number {
  return Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
}

function greeting(name: string): { hello: string; name: string } {
  const h = istHour();
  if (h >= 5 && h < 12) return { hello: "Good morning,", name: `${name}.` };
  if (h >= 12 && h < 17) return { hello: "Good afternoon,", name: `${name}.` };
  if (h >= 17 && h < 23) return { hello: "Good evening,", name: `${name}.` };
  return { hello: "Up late,", name: `${name}?` };
}

function timeSuggestion(): string {
  const h = istHour();
  if (h >= 6 && h < 11) return "Something light for breakfast under ₹200";
  if (h >= 11 && h < 16) return "A filling lunch under ₹350 that arrives in 40 minutes";
  if (h >= 16 && h < 19) return "A quick evening snack under ₹200";
  if (h >= 19 && h < 23) return "Something spicy for dinner under ₹300, in 30 minutes";
  return "Late-night comfort food, fastest delivery";
}

type Weather = { label: string; suggestion: string } | null;

function useWeather(lat: number, lng: number): Weather {
  const [w, setW] = useState<Weather>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation,weather_code&timezone=Asia%2FKolkata`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const c = d?.current;
        if (!c) return;
        const t = Math.round(c.temperature_2m);
        const rain = c.precipitation > 0 || (c.weather_code >= 51 && c.weather_code <= 99);
        if (rain) setW({ label: `Raining, ${t}°C`, suggestion: "It's raining. Something hot and comforting?" });
        else if (t >= 32) setW({ label: `${t}°C`, suggestion: "It's hot out. Something cool and refreshing?" });
        else if (t <= 18) setW({ label: `${t}°C`, suggestion: "It's chilly. Something warm and spicy?" });
        else setW({ label: `${t}°C`, suggestion: "" });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [lat, lng]);
  return w;
}

type Block =
  | { kind: "text"; key: string; text: string }
  | { kind: "tools"; key: string; tools: ToolPart[] };

function blocksOf(m: UIMessage): Block[] {
  const out: Block[] = [];
  let group: ToolPart[] = [];
  const flush = () => {
    if (group.length) out.push({ kind: "tools", key: group[0].toolCallId, tools: group });
    group = [];
  };
  m.parts.forEach((p, i) => {
    const t = asToolPart(p);
    if (t) return void group.push(t);
    if (p.type === "text" && p.text.trim()) {
      flush();
      out.push({ kind: "text", key: `${m.id}-${i}`, text: p.text });
    }
  });
  flush();
  return out;
}

/** "Microsoft Neerja Online (Natural) - English (India)" → "Neerja Online (Natural)". */
const shortVoiceName = (name: string) => name.replace(/^(Microsoft|Google)\s+/, "").replace(/\s+-\s+.*$/, "");

/** English / Hindi switch with a sliding thumb. */
function LangSwitch({ lang, onChange }: { lang: Lang; onChange: (l: Lang) => void }) {
  return (
    <div className="relative flex rounded-full bg-surface-2 p-0.5 text-[11px] font-medium" role="radiogroup" aria-label="Voice language">
      <span
        className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-soft transition-transform duration-500 ease-[var(--ease-out)] ${lang === "hi-IN" ? "translate-x-full" : ""}`}
        aria-hidden
      />
      {(["en-IN", "hi-IN"] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={lang === l}
          title={l === "en-IN" ? "English (India)" : "Hindi / Hinglish"}
          onClick={() => onChange(l)}
          className={`relative z-10 w-9 rounded-full py-1 transition-colors duration-300 ${lang === l ? "text-foreground" : "text-muted hover:text-foreground"}`}
        >
          {l === "en-IN" ? "EN" : "HI"}
        </button>
      ))}
    </div>
  );
}

export function Genie({
  chatId,
  initialMessages,
  profile,
  usuals,
  activeOrderId,
}: {
  chatId: string;
  initialMessages: unknown[];
  profile: GenieProfile;
  usuals: Usual[];
  activeOrderId: string | null;
}) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [queued, setQueued] = useState<string | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [trackId, setTrackId] = useState<string | null>(activeOrderId);
  const [drawer, setDrawer] = useState(false);
  const [lang, setLang] = useState<Lang>("en-IN");
  const [listening, setListening] = useState(false);
  const [speakOn, setSpeakOn] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const [ttsOk, setTtsOk] = useState(false);
  const [voices, setVoices] = useState<{ name: string; lang: string }[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [editedPreview, setEditedPreview] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [following, setFollowing] = useState(true);
  const stopListening = useRef<(() => void) | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prefs = useRef({ speakOn, lang, voiceName });
  prefs.current = { speakOn, lang, voiceName };
  const weather = useWeather(profile.lat, profile.lng);
  const firstName = profile.name.split(" ")[0];

  const refreshCart = useCallback(async () => {
    const res = await fetch("/api/cart");
    if (res.ok) setCart(await res.json());
  }, []);

  const transport = useMemo(() => new DefaultChatTransport({ api: "/api/chat" }), []);
  const { messages, sendMessage, status, error, clearError, regenerate, stop } = useChat({
    id: chatId,
    messages: initialMessages as UIMessage[],
    transport,
    onFinish: ({ message }) => {
      refreshCart();
      if (prefs.current.speakOn) speak(textOf(message), prefs.current.lang, prefs.current.voiceName || undefined);
    },
  });
  const busy = status === "submitted" || status === "streaming";

  // Browser capabilities and saved preferences (client only).
  useEffect(() => {
    setMicOk(speechSupported());
    setTtsOk(typeof window !== "undefined" && "speechSynthesis" in window);
    const savedLang = store.get("twiggy.lang");
    if (savedLang === "en-IN" || savedLang === "hi-IN") setLang(savedLang);
    setSpeakOn(store.get("twiggy.speak") === "1");
    if (window.location.search.includes("new=")) window.history.replaceState(null, "", "/chat");
  }, []);

  // The voice list loads asynchronously in most browsers; keep it in sync with the language.
  useEffect(() => {
    setVoiceName(store.get(`twiggy.voice.${lang}`) ?? "");
    return onVoicesChanged(() => setVoices(voicesFor(lang).map((v) => ({ name: v.name, lang: v.lang }))));
  }, [lang]);

  // Refresh the cart whenever a cart-related tool finishes; follow newly placed orders.
  const cartSignal = useMemo(() => {
    let n = 0;
    let lastOrder: string | null = null;
    for (const m of messages) for (const p of m.parts) {
      const t = asToolPart(p);
      if (!t || t.state !== "output-available" || !CART_TOOLS.has(t.toolName)) continue;
      n++;
      const out = t.output as { order_id?: string } | undefined;
      if (t.toolName === "place_order" && out?.order_id && !toolError(t).code) lastOrder = out.order_id;
    }
    return { n, lastOrder };
  }, [messages]);
  useEffect(() => {
    refreshCart();
  }, [cartSignal.n, refreshCart]);
  useEffect(() => {
    if (cartSignal.lastOrder) setTrackId(cartSignal.lastOrder);
  }, [cartSignal.lastOrder]);

  const lastMeta = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "assistant" && messages[i].metadata) return messages[i].metadata as MessageMeta;
    return undefined;
  }, [messages]);

  // Which preview card is still actionable: only the latest one, matching the server's pending preview.
  const previewStates = useMemo(() => {
    const states = new Map<string, PreviewState>();
    let last: { id: string; out: Preview } | null = null;
    for (const m of messages) for (const p of m.parts) {
      const t = asToolPart(p);
      if (!t || t.state !== "output-available" || toolError(t).code) continue;
      if (t.toolName === "preview_order") {
        states.set(t.toolCallId, "stale");
        last = { id: t.toolCallId, out: t.output as Preview };
      } else if (t.toolName === "place_order" && last) {
        states.set(last.id, "placed");
        last = null;
      } else if (CART_CHANGING.has(t.toolName)) {
        last = null;
      }
    }
    const pending = lastMeta?.pending;
    if (last && pending && last.id !== editedPreview) {
      const o = last.out;
      const matches =
        (o.status === "READY" && pending.status === "READY" && pending.confirmation_id === o.confirmation_id) ||
        (o.status === "NEEDS_AMOUNT_APPROVAL" && pending.status === "NEEDS_AMOUNT_APPROVAL" && pending.total === o.summary.total);
      if (matches) states.set(last.id, "active");
    }
    return states;
  }, [messages, lastMeta, editedPreview]);

  // Follow the conversation as it grows, unless the user has scrolled up to read.
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return;
    el.scrollTop = el.scrollHeight;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (!stick.current) return;
      el.scrollTo({ top: el.scrollHeight, behavior: first ? "auto" : "smooth" });
      first = false;
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    // Scrolling to the bottom only ever moves down, so moving up means the user is reading back.
    if (el.scrollTop < lastTop.current - 2 && !nearBottom) {
      stick.current = false;
      setFollowing(false);
    } else if (nearBottom) {
      stick.current = true;
      setFollowing(true);
    }
    lastTop.current = el.scrollTop;
  }

  function jumpToLatest() {
    stick.current = true;
    setFollowing(true);
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }

  // Grow the message box with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const sendText = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t) return;
      setInput("");
      stick.current = true;
      setFollowing(true);
      if (busy) {
        // Never drop what the user typed: it goes out as soon as Genie finishes the current reply.
        setQueued(t);
        return;
      }
      stopSpeaking();
      if (error) clearError();
      sendMessage({ text: t });
      setDrawer(false);
    },
    [busy, error, clearError, sendMessage],
  );
  const sendRef = useRef(sendText);
  sendRef.current = sendText;

  useEffect(() => {
    if (!busy && queued) {
      setQueued(null);
      sendRef.current(queued);
    }
  }, [busy, queued]);

  function toggleMic() {
    if (listening) {
      stopListening.current?.();
      return;
    }
    stopSpeaking();
    setListening(true);
    stopListening.current = listen(
      lang,
      (text, final) => {
        setInput(text);
        if (final) sendRef.current(text);
      },
      () => setListening(false),
    );
  }

  async function newChat() {
    // The server saves the new, empty chat (so /chat keeps opening it) and empties the cart.
    setLeaving(true);
    stopSpeaking();
    const ok = await fetch("/api/conversations", { method: "POST" }).then((r) => r.ok, () => false);
    window.location.href = ok ? "/chat" : "/chat?new=1";
  }

  const ledger = lastMeta?.constraints ?? {};
  const hello = greeting(firstName);
  const suggestions: { text: string; detail?: string }[] = [
    { text: "Something spicy under ₹300 that arrives in 30 minutes" },
    { text: timeSuggestion() },
    ...(weather?.suggestion ? [{ text: weather.suggestion }] : []),
    ...usuals.slice(0, 1).map((u) => ({ text: `Reorder my usual from ${u.restaurant_name}`, detail: `${u.items} · ${rupees(u.total)}` })),
    { text: "Kuch spicy chahiye, ₹250 ke andar, jaldi" },
  ];
  const activePreviewId = [...previewStates.entries()].find(([, s]) => s === "active")?.[0] ?? null;
  const cartCount = cart?.item_count ?? 0;
  const lastId = messages[messages.length - 1]?.id;

  const rules: [string, string][] = [
    ["Diet", DIET_LABEL[profile.diet] ?? profile.diet],
    ["Allergies", profile.allergens.length ? profile.allergens.map((a) => ALLERGEN_LABEL[a] ?? a).join(", ") : "none"],
    ["Budget", rupees(profile.budget)],
    ["Deliver to", `${profile.locality}, ${profile.city}`],
  ];

  const side = (
    <div className="flex flex-col gap-9">
      {trackId && <OrderTracker key={trackId} orderId={trackId} />}
      <CartPanel
        cart={cart}
        userCity={profile.city}
        busy={busy}
        onChange={(c) => {
          setCart(c);
          if (activePreviewId) setEditedPreview(activePreviewId);
        }}
        onCheckout={() => sendText("I'm ready to order. Show me the order preview.")}
      />
      <section>
        <p className="eyebrow flex items-center gap-1.5">
          <Icon.Shield width={13} height={13} /> Your rules
        </p>
        <ul className="mt-3 space-y-2 text-sm">
          {rules.map(([k, v]) => (
            <li key={k} className="flex items-baseline gap-2">
              <span className="text-muted">{k}</span>
              <span className="leader" />
              <span className="max-w-[60%] truncate text-right" title={v}>{v}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-muted">Checked by the server on every search, cart change and order, not just by the AI.</p>
        <Link href="/settings" className="link link-under mt-3 inline-block text-xs font-medium">Edit profile</Link>
      </section>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="z-30 shrink-0 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="flex items-center gap-3 px-4 py-2.5 sm:px-6">
          <Logo href="/chat" sub="Genie" />
          <p className="ml-6 hidden min-w-0 items-center gap-1.5 truncate text-xs text-muted md:flex">
            <Icon.Pin width={13} height={13} className="shrink-0" />
            {profile.locality}, {profile.city}
            {weather && <span className="animate-fade"> · {weather.label}</span>}
          </p>
          <nav className="ml-auto flex items-center gap-1">
            <button className="btn btn-ghost px-3.5 py-2 text-[13px]" onClick={newChat} disabled={leaving} title="Start a new chat with an empty cart">
              <Icon.Plus width={15} height={15} />
              <span className="hidden sm:inline">New chat</span>
            </button>
            <button className="btn btn-icon btn-quiet relative lg:hidden" onClick={() => setDrawer(true)} aria-label={`Cart, ${cartCount} items`}>
              <Icon.Cart />
              {cartCount > 0 && (
                <span className="animate-pop absolute right-0.5 top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[10px] font-semibold text-accent-ink">
                  {cartCount}
                </span>
              )}
            </button>
            <Link href="/settings" className="btn btn-icon btn-quiet" aria-label="Settings" title="Settings">
              <Icon.Settings />
            </Link>
            <button
              className="btn btn-icon btn-quiet"
              aria-label="Log out"
              title="Log out"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                router.push("/");
                router.refresh();
              }}
            >
              <Icon.Logout />
            </button>
          </nav>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <section className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto overflow-x-hidden">
            <div ref={content} className="mx-auto w-full max-w-3xl px-4 pb-10 pt-8 sm:px-8">
              {messages.length === 0 && (
                <div className="pt-[6vh]">
                  <h1 className="font-display text-[clamp(2.6rem,6vw,4.6rem)] leading-[0.95]">
                    <span className="line-mask"><span>{hello.hello}</span></span>
                    <span className="line-mask"><span style={{ animationDelay: "80ms" }}><em>{hello.name}</em></span></span>
                  </h1>
                  <p className="animate-rise mt-5 max-w-lg text-[1.05rem] leading-relaxed text-ink-2 [animation-delay:250ms]">
                    What are you craving? Say it in your own words, in English or Hinglish. I&rsquo;ll find it, show you the bill, and order only when you
                    say yes.
                  </p>
                  <ol className="mt-10 border-t border-border">
                    {suggestions.map((s, i) => (
                      <li key={s.text} className="animate-rise border-b border-border" style={{ animationDelay: `${330 + i * 70}ms` }}>
                        <button
                          className="group flex w-full items-center gap-5 py-4 text-left transition-[padding] duration-500 ease-[var(--ease-out)] hover:pl-2"
                          onClick={() => sendText(s.text)}
                        >
                          <span className="font-mono text-[11px] text-muted transition-colors group-hover:text-accent-strong">{String(i + 1).padStart(2, "0")}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px]">{s.text}</span>
                            {s.detail && <span className="mt-0.5 block truncate text-xs text-muted">{s.detail}</span>}
                          </span>
                          <Icon.Arrow
                            width={16}
                            height={16}
                            className="shrink-0 -translate-x-2 text-muted opacity-0 transition-all duration-500 ease-[var(--ease-out)] group-hover:translate-x-0 group-hover:text-foreground group-hover:opacity-100"
                          />
                        </button>
                      </li>
                    ))}
                  </ol>
                  <p className="animate-fade mt-6 flex items-center gap-1.5 text-xs text-muted [animation-delay:800ms]">
                    <Icon.Shield width={13} height={13} /> Your diet, allergies and budget are checked on every step.
                  </p>
                </div>
              )}

              <ol className="flex flex-col gap-8">
                {messages.map((m) =>
                  m.role === "user" ? (
                    <li key={m.id} className="flex justify-end">
                      <div className="animate-pop max-w-[82%] origin-bottom-right break-words rounded-[22px] rounded-br-[8px] bg-inverse px-4 py-2.5 text-[15px] leading-relaxed text-inverse-fg">
                        <TextPart text={textOf(m)} role="user" />
                      </div>
                    </li>
                  ) : (
                    <li key={m.id} className="flex gap-3.5">
                      <div className="pt-0.5">
                        <GenieAvatar thinking={status === "streaming" && m.id === lastId} />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col items-start gap-4">
                        {blocksOf(m).map((b) =>
                          b.kind === "text" ? (
                            <div key={b.key} className="animate-fade max-w-full break-words text-[15px] leading-[1.7] text-foreground">
                              <TextPart text={b.text} role="assistant" />
                            </div>
                          ) : (
                            <div key={b.key} className="flex w-full max-w-xl flex-col gap-4">
                              <ToolTrace tools={b.tools} />
                              {b.tools
                                .filter((t) => t.toolName === "preview_order" && t.state === "output-available" && !toolError(t).code)
                                .map((t) => (
                                  <PreviewCard
                                    key={`card-${t.toolCallId}`}
                                    preview={t.output as Preview}
                                    state={previewStates.get(t.toolCallId) ?? "stale"}
                                    disabled={busy}
                                    onSend={(text) => (text.startsWith("Not yet") ? inputRef.current?.focus() : sendText(text))}
                                  />
                                ))}
                              {b.tools
                                .filter((t) => t.toolName === "place_order" && t.state === "output-available" && !toolError(t).code)
                                .map((t) => {
                                  const o = t.output as { order_id: string; eta_minutes: number; total: number };
                                  return (
                                    <div key={`ord-${t.toolCallId}`} className="animate-pop flex w-full max-w-md items-center gap-3.5 rounded-2xl border border-border bg-surface p-3.5 pr-2">
                                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ok text-white">
                                        <svg className="draw" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <p className="font-medium">Order placed</p>
                                        <p className="truncate font-mono text-[11px] text-muted">
                                          {rupees(o.total)} · ~{o.eta_minutes} min · {o.order_id}
                                        </p>
                                      </div>
                                      <button
                                        className="btn btn-ghost shrink-0 px-3.5 py-2 text-[13px]"
                                        onClick={() => {
                                          setTrackId(o.order_id);
                                          setDrawer(true);
                                        }}
                                      >
                                        Track
                                        <Icon.Arrow className="arrow" width={14} height={14} />
                                      </button>
                                    </div>
                                  );
                                })}
                            </div>
                          ),
                        )}
                      </div>
                    </li>
                  ),
                )}
                {status === "submitted" && (
                  <li className="animate-fade flex items-center gap-3.5">
                    <GenieAvatar thinking />
                    <span className="shimmer text-sm">Genie is thinking…</span>
                  </li>
                )}
                {error && (
                  <li className="animate-rise flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                    <span>{friendlyError(error)}</span>
                    <button className="link link-under font-medium" onClick={() => regenerate()}>Try again</button>
                  </li>
                )}
              </ol>
            </div>
          </div>

          <div className="relative shrink-0 px-3 pb-3 sm:px-6 sm:pb-4">
            {/* Messages fade out beneath the composer. */}
            <div className="pointer-events-none absolute inset-x-0 -top-10 h-10 bg-gradient-to-t from-background to-transparent" aria-hidden />
            {!following && messages.length > 0 && (
              <button
                onClick={jumpToLatest}
                className="animate-pop absolute -top-12 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs shadow-lift"
              >
                <Icon.Send width={13} height={13} className="rotate-180" /> Latest
              </button>
            )}
            <div className="mx-auto max-w-3xl">
              {/* Small screens: the cart and live order live in a sheet; show what's in it here. */}
              {(trackId || cartCount > 0) && (
                <div className="mb-2 flex gap-2 lg:hidden">
                  {trackId && (
                    <button className="chip gap-1.5 border-foreground/20 py-1.5" onClick={() => setDrawer(true)}>
                      <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Track order
                    </button>
                  )}
                  {cartCount > 0 && (
                    <button className="chip py-1.5" onClick={() => setDrawer(true)}>
                      <Icon.Cart width={13} height={13} /> {cartCount} item{cartCount === 1 ? "" : "s"} · {rupees(cart?.total ?? 0)}
                    </button>
                  )}
                </div>
              )}
              {(ledger.max_total !== undefined || ledger.max_eta_minutes !== undefined || ledger.exclude_allergens?.length || ledger.diet) && (
                <div className="animate-rise mb-2 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="eyebrow mr-1 text-[10px]">This chat</span>
                  {ledger.max_total !== undefined && <span className="chip">total ≤ {rupees(ledger.max_total)}</span>}
                  {ledger.max_eta_minutes !== undefined && <span className="chip">≤ {ledger.max_eta_minutes} min</span>}
                  {ledger.exclude_allergens?.map((a) => <span key={a} className="chip">no {ALLERGEN_LABEL[a] ?? a}</span>)}
                  {ledger.diet && <span className="chip">{DIET_LABEL[ledger.diet] ?? ledger.diet}</span>}
                </div>
              )}
              {queued && (
                <p className="animate-rise mb-2 flex items-center gap-2 text-xs text-muted">
                  <span className="animate-breathe h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  <span className="min-w-0 truncate">Sends &ldquo;{queued}&rdquo; when Genie finishes.</span>
                  <button
                    className="link link-under shrink-0 font-medium text-foreground"
                    onClick={() => {
                      setInput(queued);
                      setQueued(null);
                      inputRef.current?.focus();
                    }}
                  >
                    Edit
                  </button>
                </p>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendText(input);
                }}
              >
                <div className="rounded-[26px] border border-border bg-surface shadow-lift transition-[border-color,box-shadow] duration-500 ease-[var(--ease-out)] focus-within:border-foreground/30">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        sendText(input);
                      }
                    }}
                    rows={1}
                    placeholder={listening ? "Listening…" : busy ? "Type your next message…" : "Tell Genie what you'd like to eat…"}
                    className="block max-h-40 min-h-12 w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-snug outline-none placeholder:text-muted"
                    aria-label="Message Genie"
                  />
                  <div className="flex items-center gap-1.5 px-2.5 pb-2.5 pt-1">
                    {micOk && (
                      <button
                        type="button"
                        onClick={toggleMic}
                        aria-label={listening ? "Stop listening" : "Speak your order"}
                        title={listening ? "Stop listening" : "Speak your order"}
                        className={`btn btn-icon relative h-9 w-9 shrink-0 ${listening ? "btn-accent" : "btn-quiet"}`}
                      >
                        {listening && <span className="ping-soft absolute inset-0 rounded-full bg-accent" aria-hidden />}
                        <Icon.Mic width={17} height={17} className="relative" />
                      </button>
                    )}
                    {(micOk || ttsOk) && (
                      <LangSwitch
                        lang={lang}
                        onChange={(l) => {
                          setLang(l);
                          store.set("twiggy.lang", l);
                        }}
                      />
                    )}
                    {ttsOk && (
                      <button
                        type="button"
                        aria-pressed={speakOn}
                        title={speakOn ? "Stop reading replies aloud" : "Read replies aloud"}
                        aria-label="Read replies aloud"
                        onClick={() => {
                          const on = !speakOn;
                          setSpeakOn(on);
                          store.set("twiggy.speak", on ? "1" : "0");
                          if (!on) stopSpeaking();
                        }}
                        className={`btn btn-icon h-9 w-9 shrink-0 ${speakOn ? "bg-surface-2 text-foreground" : "btn-quiet"}`}
                      >
                        <Icon.Speaker width={16} height={16} />
                      </button>
                    )}
                    {ttsOk && speakOn && voices.length > 0 && (
                      <select
                        value={voiceName}
                        aria-label="Voice"
                        onChange={(e) => {
                          setVoiceName(e.target.value);
                          store.set(`twiggy.voice.${lang}`, e.target.value);
                          speak(VOICE_SAMPLE[lang], lang, e.target.value || undefined);
                        }}
                        className="animate-fade min-w-0 max-w-[11rem] truncate rounded-full bg-surface-2 px-2.5 py-1.5 text-[11px] text-foreground outline-none"
                      >
                        <option value="">Auto: {shortVoiceName(voices[0].name)}</option>
                        {voices.map((v) => (
                          <option key={v.name} value={v.name}>{shortVoiceName(v.name)}</option>
                        ))}
                      </select>
                    )}
                    <div className="ml-auto flex items-center gap-1.5">
                      {busy && (
                        <button type="button" className="btn btn-icon btn-ghost animate-pop h-9 w-9" onClick={() => stop()} aria-label="Stop Genie" title="Stop Genie">
                          <Icon.Stop width={15} height={15} />
                        </button>
                      )}
                      <button
                        type="submit"
                        className={`btn btn-icon h-9 w-9 ${input.trim() ? "btn-primary" : "bg-surface-2 text-muted"}`}
                        disabled={!input.trim()}
                        aria-label={busy ? "Send when Genie finishes" : "Send"}
                        title={busy ? "Send when Genie finishes" : "Send"}
                      >
                        <Icon.Send width={17} height={17} />
                      </button>
                    </div>
                  </div>
                </div>
              </form>
              <p className="mt-2 hidden text-center text-[11px] text-muted sm:block">
                Genie can make mistakes. The server still checks every order against your rules.
              </p>
            </div>
          </div>
        </section>

        <aside className="hidden w-[370px] shrink-0 overflow-y-auto border-l border-border px-7 py-8 lg:block">{side}</aside>
      </div>

      {/* Cart and live order as a bottom sheet on small screens. */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Cart and order">
          <button className="animate-fade absolute inset-0 bg-black/40 backdrop-blur-[3px]" aria-label="Close" onClick={() => setDrawer(false)} />
          <div className="animate-sheet absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[28px] border-t border-border bg-background px-5 pb-8 pt-3">
            <span className="mx-auto mb-4 block h-1 w-10 rounded-full bg-border" aria-hidden />
            <div className="mb-6 flex items-center justify-between">
              <p className="font-display text-3xl">Your order</p>
              <button className="btn btn-icon btn-quiet" onClick={() => setDrawer(false)} aria-label="Close">
                <Icon.Close />
              </button>
            </div>
            {side}
          </div>
        </div>
      )}
    </div>
  );
}
