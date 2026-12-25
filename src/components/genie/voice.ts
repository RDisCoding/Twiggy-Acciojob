"use client";

/** Browser speech (Web Speech API): speech-to-text for the mic button, text-to-speech for replies. */

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
};

export function speechSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function listen(lang: string, onText: (text: string, final: boolean) => void, onEnd: () => void): () => void {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) { onEnd(); return () => {}; }
  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (e) => {
    let text = "";
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final = e.results[i].isFinal;
    }
    onText(text, final);
  };
  rec.onerror = () => onEnd();
  rec.onend = onEnd;
  rec.start();
  return () => rec.stop();
}

/**
 * Text-to-speech uses the browser's own voices (free). Quality varies a lot by voice, so the best
 * one for the language is picked automatically: Edge's "Online (Natural)" neural voices (e.g.
 * Microsoft Neerja for Indian English, Swara for Hindi) and Chrome's Google voices sound far more
 * fluent than the default system voice. The user can also choose one.
 */
function voiceScore(v: SpeechSynthesisVoice, lang: string): number {
  const vl = v.lang.replace("_", "-").toLowerCase();
  const want = lang.toLowerCase();
  let s: number;
  if (vl === want) s = 100;
  else if (vl.split("-")[0] === want.split("-")[0]) s = 60;
  else return -1;
  if (/natural|neural/i.test(v.name)) s += 40;
  if (/google/i.test(v.name)) s += 25;
  if (/online/i.test(v.name)) s += 10;
  if (/premium|enhanced/i.test(v.name)) s += 10;
  return s;
}

/** The voices for a language, best first. */
export function voicesFor(lang: string): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  return window.speechSynthesis
    .getVoices()
    .map((v) => ({ v, s: voiceScore(v, lang) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.v);
}

/** Calls back with the voice list now and whenever the browser finishes loading it. */
export function onVoicesChanged(cb: () => void): () => void {
  if (typeof window === "undefined" || !window.speechSynthesis) return () => {};
  cb();
  window.speechSynthesis.addEventListener("voiceschanged", cb);
  return () => window.speechSynthesis.removeEventListener("voiceschanged", cb);
}

/** Turns a chat reply into something pleasant to listen to. */
export function speakable(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // markdown links → their text
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u20E3/gu, "") // emojis, keycaps (1️⃣ → 1)
    .replace(/[*`]/g, "")
    .replace(/order id:?\s*ord_\w+/gi, "")
    .replace(/\bord_\w+/gi, "your order")
    .replace(/\s*\(\s*[DR]\d{3,4}\s*\)|\b[DR]\d{3,4}\b/g, "")
    .replace(/₹\s?(\d+(?:,\d+)*(?:\.\d+)?)/g, "$1 rupees")
    .replace(/(\d+)\s*[×x]\s+/g, "$1 ")
    .replace(/~\s?/g, "about ")
    .replace(/\bmins?\b/g, "minutes")
    .replace(/[#_>|]/g, "")
    .replace(/\s*[–—]\s*/g, ", ")
    .replace(/^[ \t]*[-•][ \t]*/gm, "") // list bullets
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i, all) => (i < all.length - 1 && !/[.!?:,]$/.test(l) ? `${l}.` : l)) // a line break is a pause
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits text into chunks of whole sentences (long utterances get cut off in some browsers). */
function chunks(text: string, max = 180): string[] {
  const out: string[] = [];
  let cur = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (cur && (cur + " " + sentence).length > max) {
      out.push(cur);
      cur = sentence;
    } else cur = cur ? `${cur} ${sentence}` : sentence;
  }
  if (cur) out.push(cur);
  return out;
}

export function speak(text: string, lang: string, voiceName?: string) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const clean = speakable(text).slice(0, 900);
  if (!clean) return;
  const voices = voicesFor(lang);
  const voice = voices.find((v) => v.name === voiceName) ?? voices[0];
  window.speechSynthesis.cancel();
  for (const part of chunks(clean)) {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = voice?.lang ?? lang;
    if (voice) u.voice = voice;
    u.rate = voice && /natural|neural|google/i.test(voice.name) ? 1 : 1.05;
    window.speechSynthesis.speak(u);
  }
}

export function stopSpeaking() {
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
