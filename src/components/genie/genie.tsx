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

function timeSuggestion(): { emoji: string; text: string } {
  const h = istHour();
  if (h >= 6 && h < 11) return { emoji: "☕", text: "Something light for breakfast under ₹200" };
  if (h >= 11 && h < 16) return { emoji: "🍛", text: "A filling lunch under ₹350 that arrives in 40 minutes" };
  if (h >= 16 && h < 19) return { emoji: "🥟", text: "A quick evening snack under ₹200" };
  if (h >= 19 && h < 23) return { emoji: "🍲", text: "Something spicy for dinner under ₹300, in 30 minutes" };
  return { emoji: "🌙", text: "Late-night comfort food, fastest delivery" };
}

type Weather = { label: string; emoji: string; suggestion: string } | null;

function useWeather(lat: number, lng: number, city: string): Weather {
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
        if (rain) setW({ label: `Raining · ${t}°C`, emoji: "☔", suggestion: "It's raining. Something hot and comforting?" });
        else if (t >= 32) setW({ label: `${t}°C in ${city}`, emoji: "🧊", suggestion: "It's hot out. Something cool and refreshing?" });
        else if (t <= 18) setW({ label: `${t}°C in ${city}`, emoji: "🔥", suggestion: "It's chilly. Something warm and spicy?" });
        else setW({ label: `${t}°C in ${city}`, emoji: "", suggestion: "" });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [lat, lng, city]);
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
  const stopListening = useRef<(() => void) | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prefs = useRef({ speakOn, lang, voiceName });
  prefs.current = { speakOn, lang, voiceName };
  const weather = useWeather(profile.lat, profile.lng, profile.city);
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

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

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
    // Every new chat starts with an empty cart, so nothing from an earlier chat leaks into the next order.
    setLeaving(true);
    stopSpeaking();
    await fetch("/api/cart", { method: "DELETE" }).catch(() => {});
    window.location.href = "/chat?new=1";
  }

  const ledger = lastMeta?.constraints ?? {};
  const suggestions: { emoji: string; text: string; detail?: string }[] = [
    { emoji: "🌶️", text: "Something spicy under ₹300 that arrives in 30 minutes" },
    timeSuggestion(),
    ...(weather?.suggestion ? [{ emoji: weather.emoji, text: weather.suggestion }] : []),
    ...usuals.slice(0, 1).map((u) => ({ emoji: "🔁", text: `Reorder my usual from ${u.restaurant_name}`, detail: `${u.items} · ${rupees(u.total)}` })),
    { emoji: "🗣️", text: "Kuch spicy chahiye, ₹250 ke andar, jaldi" },
  ];
  const activePreviewId = [...previewStates.entries()].find(([, s]) => s === "active")?.[0] ?? null;
  const cartCount = cart?.item_count ?? 0;

  const profileChips = (
    <>
      <span className="chip">🌱 {DIET_LABEL[profile.diet] ?? profile.diet}</span>
      {profile.allergens.map((a) => (
        <span key={a} className="chip border-danger/30 bg-danger-soft text-danger">🚫 no {ALLERGEN_LABEL[a] ?? a}</span>
      ))}
      <span className="chip">💰 {rupees(profile.budget)}</span>
      <span className="chip"><Icon.Pin width={13} height={13} /> {profile.locality}, {profile.city}</span>
    </>
  );

  const side = (
    <div className="flex flex-col gap-3">
      {trackId && <OrderTracker key={trackId} orderId={trackId} />}
      <CartPanel
        cart={cart}
        busy={busy}
        onChange={(c) => {
          setCart(c);
          if (activePreviewId) setEditedPreview(activePreviewId);
        }}
        onCheckout={() => sendText("I'm ready to order. Show me the order preview.")}
      />
      <div className="card p-4 text-xs text-muted">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Icon.Shield width={16} height={16} className="text-ok" /> Genie always follows your profile
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">{profileChips}</div>
        <p className="mt-2.5 leading-relaxed">These are checked by the server on every search, cart change and order, not just by the AI.</p>
        <Link href="/settings" className="mt-2 inline-block font-semibold text-accent hover:underline">Edit profile →</Link>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="z-30 border-b border-border bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2.5 sm:px-4">
          <Logo href="/chat" />
          <div className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-hidden md:flex">
            {profileChips}
            {weather && <span className="chip text-muted">{weather.label}</span>}
          </div>
          <nav className="ml-auto flex items-center gap-1">
            <button className="btn btn-ghost px-3 py-2" onClick={newChat} disabled={leaving} title="Start a new chat with an empty cart">
              <Icon.Plus width={16} height={16} />
              <span className="hidden sm:inline">New chat</span>
            </button>
            <button className="btn btn-icon btn-quiet relative lg:hidden" onClick={() => setDrawer(true)} aria-label={`Cart, ${cartCount} items`}>
              <Icon.Cart />
              {cartCount > 0 && (
                <span className="bg-brand absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white">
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

      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 lg:grid-cols-[minmax(0,1fr)_350px] lg:gap-5 lg:px-4">
        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 sm:px-4 lg:px-1">
            {messages.length === 0 && (
              <div className="animate-rise mx-auto mt-2 max-w-2xl text-center sm:mt-8">
                <span className="bg-brand mx-auto flex h-16 w-16 items-center justify-center rounded-3xl text-4xl shadow-[0_8px_24px_rgb(240_83_42/0.35)]" aria-hidden>
                  🧞
                </span>
                <h1 className="font-display mt-4 text-3xl font-extrabold sm:text-4xl">What are you craving, {firstName}?</h1>
                <p className="mx-auto mt-2 max-w-lg text-muted">
                  Tell me in your own words, in English or Hinglish. I&rsquo;ll find it, show you the cart, and order only when you say yes.
                </p>
                <div className="mt-6 grid gap-2.5 text-left sm:grid-cols-2">
                  {suggestions.map((s) => (
                    <button
                      key={s.text}
                      className="card group flex items-start gap-3 p-3.5 text-left text-sm transition hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-[var(--shadow-lg)]"
                      onClick={() => sendText(s.text)}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-lg" aria-hidden>{s.emoji}</span>
                      <span className="min-w-0">
                        <span className="font-medium group-hover:text-accent">{s.text}</span>
                        {s.detail && <span className="mt-0.5 block truncate text-xs text-muted">{s.detail}</span>}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-muted">
                  <Icon.Shield width={14} height={14} /> Your diet, allergies and budget are checked on every step.
                </p>
              </div>
            )}

            <ol className="mx-auto flex max-w-3xl flex-col gap-5">
              {messages.map((m) =>
                m.role === "user" ? (
                  <li key={m.id} className="animate-rise flex justify-end">
                    <div className="bg-brand max-w-[85%] break-words rounded-2xl rounded-br-md px-4 py-2.5 text-white shadow-[0_4px_14px_rgb(240_83_42/0.25)]">
                      <TextPart text={textOf(m)} role="user" />
                    </div>
                  </li>
                ) : (
                  <li key={m.id} className="animate-rise flex gap-2.5">
                    <GenieAvatar />
                    <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                      {blocksOf(m).map((b) =>
                        b.kind === "text" ? (
                          <div key={b.key} className="max-w-full break-words rounded-2xl rounded-tl-md border border-border bg-surface px-4 py-2.5 shadow-soft">
                            <TextPart text={b.text} role="assistant" />
                          </div>
                        ) : (
                          <div key={b.key} className="flex w-full max-w-xl flex-col gap-2">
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
                                  <div key={`ord-${t.toolCallId}`} className="card overflow-hidden border-ok/40">
                                    <div className="flex items-center gap-3 bg-ok-soft px-4 py-3">
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ok text-white">
                                        <Icon.Check width={18} height={18} />
                                      </span>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-ok">Order placed!</p>
                                        <p className="truncate text-xs text-muted">
                                          {rupees(o.total)} · arriving in ~{o.eta_minutes} min · {o.order_id}
                                        </p>
                                      </div>
                                    </div>
                                    <button
                                      className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-semibold text-accent hover:bg-surface-2"
                                      onClick={() => {
                                        setTrackId(o.order_id);
                                        setDrawer(true);
                                      }}
                                    >
                                      <span>🛵 Track it live</span>
                                      <span aria-hidden>→</span>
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
                <li className="flex items-center gap-2.5">
                  <GenieAvatar />
                  <span className="flex items-center gap-1 rounded-2xl rounded-tl-md border border-border bg-surface px-4 py-3" aria-hidden>
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-accent [animation-delay:240ms]" />
                  </span>
                  <span className="text-xs text-muted">Genie is thinking…</span>
                </li>
              )}
              {error && (
                <li className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
                  {friendlyError(error)}{" "}
                  <button className="font-semibold underline" onClick={() => regenerate()}>Try again</button>
                </li>
              )}
            </ol>
            <div ref={bottom} />
          </div>

          <div className="border-t border-border bg-background/95 px-3 pb-3 pt-2.5 backdrop-blur sm:px-4 lg:px-1">
            {/* Small screens: the cart and live order live in a drawer; show what's in it here. */}
            {(trackId || cartCount > 0) && (
              <div className="mx-auto mb-2 flex max-w-3xl gap-2 lg:hidden">
                {trackId && (
                  <button className="chip border-accent/40 bg-accent-soft py-1.5 text-accent" onClick={() => setDrawer(true)}>🛵 Track order</button>
                )}
                {cartCount > 0 && (
                  <button className="chip py-1.5" onClick={() => setDrawer(true)}>
                    🛒 {cartCount} item{cartCount === 1 ? "" : "s"} · {rupees(cart?.total ?? 0)}
                  </button>
                )}
              </div>
            )}
            {(ledger.max_total !== undefined || ledger.max_eta_minutes !== undefined || ledger.exclude_allergens?.length || ledger.diet) && (
              <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted">Remembered for this chat:</span>
                {ledger.max_total !== undefined && <span className="chip">total ≤ {rupees(ledger.max_total)}</span>}
                {ledger.max_eta_minutes !== undefined && <span className="chip">≤ {ledger.max_eta_minutes} min</span>}
                {ledger.exclude_allergens?.map((a) => <span key={a} className="chip">no {ALLERGEN_LABEL[a] ?? a}</span>)}
                {ledger.diet && <span className="chip">{DIET_LABEL[ledger.diet] ?? ledger.diet}</span>}
              </div>
            )}
            {queued && (
              <p className="mx-auto mb-2 flex max-w-3xl items-center gap-2 text-xs text-muted">
                <span className="min-w-0 truncate">⏳ Will send “{queued}” when Genie finishes.</span>
                <button
                  className="shrink-0 font-semibold text-accent hover:underline"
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
              className="mx-auto max-w-3xl"
              onSubmit={(e) => {
                e.preventDefault();
                sendText(input);
              }}
            >
              <div className="flex items-end gap-1.5 rounded-[22px] border border-border bg-surface p-1.5 shadow-soft transition focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_18%,transparent)]">
                {micOk && (
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={listening ? "Stop listening" : "Speak your order"}
                    title={listening ? "Stop listening" : "Speak your order"}
                    className={`btn btn-icon shrink-0 ${listening ? "btn-primary animate-pulse" : "btn-quiet"}`}
                  >
                    <Icon.Mic />
                  </button>
                )}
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
                  className="max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-[0.95rem] leading-snug outline-none placeholder:text-muted"
                  aria-label="Message Genie"
                />
                {busy && (
                  <button type="button" className="btn btn-icon btn-ghost shrink-0" onClick={() => stop()} aria-label="Stop Genie" title="Stop Genie">
                    <Icon.Stop width={16} height={16} />
                  </button>
                )}
                <button
                  type="submit"
                  className="btn btn-icon btn-primary shrink-0"
                  disabled={!input.trim()}
                  aria-label={busy ? "Send when Genie finishes" : "Send"}
                  title={busy ? "Send when Genie finishes" : "Send"}
                >
                  <Icon.Send />
                </button>
              </div>
            </form>
            {(micOk || ttsOk) && (
              <div className="mx-auto mt-2 flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-xs text-muted">
                <label className="flex items-center gap-1.5">
                  Language
                  <select
                    value={lang}
                    onChange={(e) => {
                      const l = e.target.value as Lang;
                      setLang(l);
                      store.set("twiggy.lang", l);
                    }}
                    className="rounded-lg border border-border bg-surface px-1.5 py-1 text-foreground"
                  >
                    <option value="en-IN">English (India)</option>
                    <option value="hi-IN">Hindi / Hinglish</option>
                  </select>
                </label>
                {ttsOk && (
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      className="accent-[var(--accent)]"
                      checked={speakOn}
                      onChange={(e) => {
                        setSpeakOn(e.target.checked);
                        store.set("twiggy.speak", e.target.checked ? "1" : "0");
                        if (!e.target.checked) stopSpeaking();
                      }}
                    />
                    <Icon.Speaker width={14} height={14} /> Read replies aloud
                  </label>
                )}
                {ttsOk && speakOn && voices.length > 0 && (
                  <label className="flex min-w-0 items-center gap-1.5">
                    Voice
                    <select
                      value={voiceName}
                      onChange={(e) => {
                        setVoiceName(e.target.value);
                        store.set(`twiggy.voice.${lang}`, e.target.value);
                        speak(VOICE_SAMPLE[lang], lang, e.target.value || undefined);
                      }}
                      className="max-w-[13rem] truncate rounded-lg border border-border bg-surface px-1.5 py-1 text-foreground"
                    >
                      <option value="">Auto: {shortVoiceName(voices[0].name)}</option>
                      {voices.map((v) => (
                        <option key={v.name} value={v.name}>{shortVoiceName(v.name)}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
        </section>

        <aside className="hidden min-h-0 overflow-y-auto py-5 lg:block">{side}</aside>
      </div>

      {/* Cart and live order as a bottom sheet on small screens. */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Cart and order">
          <button className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" aria-label="Close" onClick={() => setDrawer(false)} />
          <div className="animate-rise absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl border-t border-border bg-background p-4 pb-6 shadow-[var(--shadow-lg)]">
            <div className="mb-3 flex items-center justify-between">
              <span className="mx-auto h-1.5 w-10 rounded-full bg-border" aria-hidden />
            </div>
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-lg font-bold">Your order</p>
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
