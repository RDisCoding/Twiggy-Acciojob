"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { asToolPart, PreviewCard, TextPart, ToolTrace, toolError, type PreviewState, type ToolPart } from "./message-parts";
import { CartPanel, OrderTracker } from "./side-panel";
import { listen, speak, speechSupported, stopSpeaking } from "./voice";
import { ALLERGEN_LABEL, DIET_LABEL, rupees, type CartView, type GenieProfile, type MessageMeta, type Preview, type Usual } from "./types";

const CART_TOOLS = new Set(["add_to_cart", "update_cart_item", "clear_cart", "view_cart", "place_order", "preview_order"]);
const CART_CHANGING = new Set(["add_to_cart", "update_cart_item", "clear_cart"]);

const textOf = (m: UIMessage) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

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

function timeSuggestion(): string {
  const h = istHour();
  if (h >= 6 && h < 11) return "Something light for breakfast under ₹200";
  if (h >= 11 && h < 16) return "A filling lunch under ₹350 that arrives in 40 minutes";
  if (h >= 16 && h < 19) return "A quick evening snack under ₹200";
  if (h >= 19 && h < 23) return "Something spicy for dinner under ₹300, in 30 minutes";
  return "Late-night comfort food, fastest delivery";
}

type Weather = { label: string; suggestion: string } | null;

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
        if (rain) setW({ label: `Raining in ${city} · ${t}°C`, suggestion: "It's raining. Something hot and comforting?" });
        else if (t >= 32) setW({ label: `${t}°C in ${city}`, suggestion: "It's hot out. Something cool and refreshing?" });
        else if (t <= 18) setW({ label: `${t}°C in ${city}`, suggestion: "It's chilly. Something warm and spicy?" });
        else setW({ label: `${t}°C in ${city}`, suggestion: "" });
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
  const [cart, setCart] = useState<CartView | null>(null);
  const [trackId, setTrackId] = useState<string | null>(activeOrderId);
  const [panelOpen, setPanelOpen] = useState(false);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [speakOn, setSpeakOn] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  const [editedPreview, setEditedPreview] = useState<string | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prefs = useRef({ speakOn, lang });
  prefs.current = { speakOn, lang };
  const weather = useWeather(profile.lat, profile.lng, profile.city);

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
      if (prefs.current.speakOn) speak(textOf(message), prefs.current.lang);
    },
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    setVoiceOk(speechSupported());
    if (window.location.search.includes("new=")) window.history.replaceState(null, "", "/chat");
  }, []);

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

  const sendText = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t || busy) return;
      stopSpeaking();
      if (error) clearError();
      sendMessage({ text: t });
      setInput("");
      setPanelOpen(false);
    },
    [busy, error, clearError, sendMessage],
  );
  const sendRef = useRef(sendText);
  sendRef.current = sendText;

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

  const ledger = lastMeta?.constraints ?? {};
  const suggestions = [
    "Something spicy under ₹300 that arrives in 30 minutes",
    timeSuggestion(),
    ...(weather?.suggestion ? [weather.suggestion] : []),
    ...usuals.slice(0, 1).map((u) => `Reorder my usual from ${u.restaurant_name}`),
    "Kuch spicy chahiye, ₹250 ke andar, jaldi",
  ];
  const activePreviewId = [...previewStates.entries()].find(([, s]) => s === "active")?.[0] ?? null;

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
        <p className="font-semibold text-foreground">Genie always follows your profile</p>
        <p className="mt-1">
          {DIET_LABEL[profile.diet] ?? profile.diet}
          {profile.allergens.length ? ` · never ${profile.allergens.map((a) => ALLERGEN_LABEL[a] ?? a).join(", ")}` : ""} · budget {rupees(profile.budget)} ·
          delivering to {profile.locality}, {profile.city}
        </p>
        <p className="mt-1">These are checked by the server on every search, cart change and order, not just by the AI.</p>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
        <Link href="/chat" className="font-bold">
          <span className="text-accent">Twiggy</span> Genie
        </Link>
        <div className="hidden min-w-0 flex-1 gap-1.5 overflow-hidden md:flex">
          <span className="chip">{DIET_LABEL[profile.diet] ?? profile.diet}</span>
          {profile.allergens.map((a) => (
            <span key={a} className="chip border-danger/40 text-danger">no {ALLERGEN_LABEL[a] ?? a}</span>
          ))}
          <span className="chip">budget {rupees(profile.budget)}</span>
          <span className="chip">{profile.locality}, {profile.city}</span>
          {weather && <span className="chip text-muted">{weather.label}</span>}
        </div>
        <nav className="ml-auto flex items-center gap-1.5 text-sm">
          <button className="btn btn-ghost px-2.5 py-1.5 lg:hidden" onClick={() => setPanelOpen((v) => !v)}>
            {cart?.item_count ? `Cart · ${rupees(cart.total)}` : "Cart"}
          </button>
          <a href="/chat?new=1" className="btn btn-ghost px-2.5 py-1.5">New chat</a>
          <Link href="/settings" className="btn btn-ghost px-2.5 py-1.5">Settings</Link>
          <button
            className="btn btn-ghost px-2.5 py-1.5"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              router.push("/");
              router.refresh();
            }}
          >
            Log out
          </button>
        </nav>
      </header>

      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 lg:grid-cols-[1fr_340px] lg:gap-4 lg:px-4">
        <section className="flex min-h-0 flex-col">
          <div className="flex-1 overflow-y-auto px-4 py-4 lg:px-0">
            {panelOpen && <div className="mb-4 lg:hidden">{side}</div>}
            {messages.length === 0 && (
              <div className="mx-auto mt-6 max-w-xl text-center">
                <h1 className="text-2xl font-bold">Hi {profile.name.split(" ")[0]}! What are you in the mood for?</h1>
                <p className="mt-2 text-sm text-muted">
                  Tell me what you want in your own words, in English or Hinglish. I&rsquo;ll find it, show you the cart, and order only when you say yes.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {suggestions.map((s) => (
                    <button key={s} className="chip px-3 py-1.5 text-sm hover:border-accent" onClick={() => sendText(s)}>{s}</button>
                  ))}
                </div>
                {usuals[0] && (
                  <p className="mt-4 text-xs text-muted">
                    Your usual: {usuals[0].items} from {usuals[0].restaurant_name} ({rupees(usuals[0].total)})
                  </p>
                )}
              </div>
            )}
            <ol className="mx-auto flex max-w-3xl flex-col gap-4">
              {messages.map((m) => (
                <li key={m.id} className={m.role === "user" ? "flex justify-end" : "flex flex-col gap-2"}>
                  {m.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-4 py-2 text-white">
                      <TextPart text={textOf(m)} role="user" />
                    </div>
                  ) : (
                    blocksOf(m).map((b) =>
                      b.kind === "text" ? (
                        <div key={b.key} className="max-w-[92%] rounded-2xl rounded-bl-sm bg-surface px-4 py-2.5 shadow-[0_1px_0_var(--border)]">
                          <TextPart text={b.text} role="assistant" />
                        </div>
                      ) : (
                        <div key={b.key} className="flex max-w-[92%] flex-col gap-2">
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
                                <div key={`ord-${t.toolCallId}`} className="card border-ok bg-ok-soft p-3 text-sm">
                                  <span className="font-semibold text-ok">Order {o.order_id} placed</span> · {rupees(o.total)} · arriving in ~{o.eta_minutes} min.{" "}
                                  <button className="underline" onClick={() => { setTrackId(o.order_id); setPanelOpen(true); }}>Track it live</button>
                                </div>
                              );
                            })}
                        </div>
                      ),
                    )
                  )}
                </li>
              ))}
              {status === "submitted" && (
                <li className="flex items-center gap-2 text-sm text-muted">
                  <span className="inline-flex gap-1" aria-hidden>
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted [animation-delay:240ms]" />
                  </span>
                  Genie is thinking…
                </li>
              )}
              {error && (
                <li className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
                  {friendlyError(error)}{" "}
                  <button className="font-semibold underline" onClick={() => regenerate()}>Try again</button>
                </li>
              )}
            </ol>
            <div ref={bottom} />
          </div>

          <div className="border-t border-border bg-background px-4 pb-4 pt-2 lg:px-0">
            {(ledger.max_total !== undefined || ledger.max_eta_minutes !== undefined || ledger.exclude_allergens?.length || ledger.diet) && (
              <div className="mx-auto mb-2 flex max-w-3xl flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted">Remembered for this chat:</span>
                {ledger.max_total !== undefined && <span className="chip">total ≤ {rupees(ledger.max_total)}</span>}
                {ledger.max_eta_minutes !== undefined && <span className="chip">≤ {ledger.max_eta_minutes} min</span>}
                {ledger.exclude_allergens?.map((a) => <span key={a} className="chip">no {ALLERGEN_LABEL[a] ?? a}</span>)}
                {ledger.diet && <span className="chip">{DIET_LABEL[ledger.diet] ?? ledger.diet}</span>}
              </div>
            )}
            <form
              className="mx-auto flex max-w-3xl items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                sendText(input);
              }}
            >
              {voiceOk && (
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleMic}
                    aria-label={listening ? "Stop listening" : "Speak your order"}
                    className={`btn h-11 w-11 rounded-full p-0 ${listening ? "btn-primary animate-pulse" : "btn-ghost"}`}
                  >
                    🎤
                  </button>
                </div>
              )}
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendText(input);
                  }
                }}
                rows={1}
                placeholder={listening ? "Listening…" : "e.g. something spicy under ₹300, no peanuts"}
                className="input max-h-40 min-h-11 flex-1 resize-none"
                aria-label="Message Genie"
              />
              {busy ? (
                <button type="button" className="btn btn-ghost h-11" onClick={() => stop()}>Stop</button>
              ) : (
                <button type="submit" className="btn btn-primary h-11" disabled={!input.trim()}>Send</button>
              )}
            </form>
            {voiceOk && (
              <div className="mx-auto mt-1.5 flex max-w-3xl items-center gap-3 text-xs text-muted">
                <label className="flex items-center gap-1">
                  Voice language
                  <select value={lang} onChange={(e) => setLang(e.target.value as "en-IN" | "hi-IN")} className="rounded border border-border bg-surface px-1 py-0.5">
                    <option value="en-IN">English (India)</option>
                    <option value="hi-IN">Hindi / Hinglish</option>
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={speakOn} onChange={(e) => { setSpeakOn(e.target.checked); if (!e.target.checked) stopSpeaking(); }} />
                  Read replies aloud
                </label>
              </div>
            )}
          </div>
        </section>

        <aside className="hidden min-h-0 overflow-y-auto py-4 lg:block">{side}</aside>
      </div>
    </div>
  );
}
