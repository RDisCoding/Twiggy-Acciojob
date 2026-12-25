import { describe, expect, it, vi } from "vitest";
import { isEmptyAnswer, isToolCallGlitch, retryToolCallGlitches } from "@/agent/retry";

type Mw = typeof retryToolCallGlitches;
type StreamArgs = Parameters<NonNullable<Mw["wrapStream"]>>[0];
type GenArgs = Parameters<NonNullable<Mw["wrapGenerate"]>>[0];

const GLITCH = { message: "tool call validation failed: attempted to call tool 'search_restaurants<|channel|>commentary' which was not in request.tools", code: "tool_use_failed" };

function streamOf(parts: unknown[]) {
  return new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });
}

async function readAll(stream: ReadableStream<unknown>) {
  const out: unknown[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out.push(value);
  }
}

const wrapStream = (doStream: () => Promise<unknown>) =>
  retryToolCallGlitches.wrapStream!({ doStream, doGenerate: vi.fn(), params: {}, model: {} } as unknown as StreamArgs);
const wrapGenerate = (doGenerate: () => Promise<unknown>) =>
  retryToolCallGlitches.wrapGenerate!({ doGenerate, doStream: vi.fn(), params: {}, model: {} } as unknown as GenArgs);

describe("isToolCallGlitch", () => {
  it("recognises Groq's tool_use_failed in errors, bodies and stream error parts", () => {
    expect(isToolCallGlitch(new Error("Tool call validation failed: tool call validation failed"))).toBe(true);
    expect(isToolCallGlitch(Object.assign(new Error("Bad Request"), { responseBody: '{"error":{"code":"tool_use_failed"}}' }))).toBe(true);
    expect(isToolCallGlitch(GLITCH)).toBe(true);
    expect(isToolCallGlitch(new Error("Rate limit reached"))).toBe(false);
    expect(isToolCallGlitch(undefined)).toBe(false);
  });
});

describe("retryToolCallGlitches", () => {
  it("retries a generate call that failed with a garbled tool call", async () => {
    const doGenerate = vi.fn().mockRejectedValueOnce(new Error(GLITCH.message)).mockResolvedValueOnce({ content: [{ type: "text", text: "ok" }] });
    await expect(wrapGenerate(doGenerate)).resolves.toEqual({ content: [{ type: "text", text: "ok" }] });
    expect(doGenerate).toHaveBeenCalledTimes(2);
  });

  it("does not retry other errors", async () => {
    const doGenerate = vi.fn().mockRejectedValue(new Error("Rate limit reached"));
    await expect(wrapGenerate(doGenerate)).rejects.toThrow("Rate limit");
    expect(doGenerate).toHaveBeenCalledTimes(1);
  });

  it("gives up after two retries", async () => {
    const doGenerate = vi.fn().mockRejectedValue(new Error(GLITCH.message));
    await expect(wrapGenerate(doGenerate)).rejects.toThrow("tool call validation");
    expect(doGenerate).toHaveBeenCalledTimes(3);
  });

  it("silently retries a stream that failed before any text was shown", async () => {
    const doStream = vi
      .fn()
      .mockResolvedValueOnce({ stream: streamOf([{ type: "stream-start", warnings: [] }, { type: "reasoning-delta", id: "r", delta: "thinking" }, { type: "error", error: GLITCH }]) })
      .mockResolvedValueOnce({ stream: streamOf([{ type: "stream-start", warnings: [] }, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Hi" }, { type: "finish" }]) });
    const r = await wrapStream(doStream);
    const parts = (await readAll(r.stream)) as { type: string; delta?: string }[];
    expect(doStream).toHaveBeenCalledTimes(2);
    expect(parts.map((p) => p.type)).toEqual(["stream-start", "text-start", "text-delta", "finish"]);
    expect(parts.some((p) => p.delta === "thinking")).toBe(false);
  });

  it("passes the error through once text has been shown", async () => {
    const doStream = vi.fn().mockResolvedValueOnce({
      stream: streamOf([{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: "Hi" }, { type: "error", error: GLITCH }]),
    });
    const parts = (await readAll((await wrapStream(doStream)).stream)) as { type: string }[];
    expect(doStream).toHaveBeenCalledTimes(1);
    expect(parts.map((p) => p.type)).toEqual(["text-start", "text-delta", "error"]);
  });

  it("retries an empty answer (stopped with no text and no tool call)", async () => {
    const empty = { content: [{ type: "reasoning", text: "thinking" }], finishReason: "stop" };
    const ok = { content: [{ type: "text", text: "Here you go" }], finishReason: "stop" };
    const doGenerate = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce(ok);
    await expect(wrapGenerate(doGenerate)).resolves.toBe(ok);
    expect(doGenerate).toHaveBeenCalledTimes(2);

    const always = vi.fn().mockResolvedValue(empty);
    await expect(wrapGenerate(always)).resolves.toBe(empty); // gives up after two retries
    expect(always).toHaveBeenCalledTimes(3);
  });

  it("silently retries a stream that finished with nothing to show", async () => {
    const doStream = vi
      .fn()
      .mockResolvedValueOnce({ stream: streamOf([{ type: "reasoning-delta", id: "r", delta: "thinking" }, { type: "finish", finishReason: "stop" }]) })
      .mockResolvedValueOnce({ stream: streamOf([{ type: "text-delta", id: "t", delta: "Hi" }, { type: "finish", finishReason: "stop" }]) });
    const parts = (await readAll((await wrapStream(doStream)).stream)) as { type: string }[];
    expect(doStream).toHaveBeenCalledTimes(2);
    expect(parts.map((p) => p.type)).toEqual(["text-delta", "finish"]);
  });

  it("keeps a tool-call step as it is", async () => {
    const original = [{ type: "tool-call", toolCallId: "1", toolName: "view_cart", input: "{}" }, { type: "finish", finishReason: "tool-calls" }];
    const doStream = vi.fn().mockResolvedValueOnce({ stream: streamOf(original) });
    expect(await readAll((await wrapStream(doStream)).stream)).toEqual(original);
    expect(isEmptyAnswer({ content: [{ type: "tool-call" }], finishReason: "stop" })).toBe(false);
    expect(isEmptyAnswer({ content: [{ type: "text", text: "  " }], finishReason: "stop" })).toBe(true);
    expect(isEmptyAnswer({ content: [], finishReason: "length" })).toBe(false);
  });

  it("passes a normal stream through unchanged", async () => {
    const original = [{ type: "stream-start", warnings: [] }, { type: "tool-call", toolCallId: "1", toolName: "view_cart", input: "{}" }, { type: "finish" }];
    const parts = await readAll((await wrapStream(vi.fn().mockResolvedValueOnce({ stream: streamOf(original) }))).stream);
    expect(parts).toEqual(original);
  });
});
