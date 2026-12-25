import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";

/**
 * Retries one model call after a one-off sampling glitch. Two kinds are seen with gpt-oss on Groq:
 *  - a broken tool name (e.g. "search_restaurants<|channel|>commentary"): Groq rejects the whole call
 *    with `tool_use_failed`. The AI SDK does not retry it (it is an HTTP 400);
 *  - an empty answer: the model stops after its hidden reasoning with no text and no tool call, so
 *    the user would see nothing.
 * The same request usually succeeds on a second try.
 *
 * Streaming: parts are held back until the first visible text arrives. If the glitch happens before
 * that, the user has seen nothing, so the call is silently retried. After text has been shown the
 * error passes through unchanged (retrying would repeat text).
 */

const MAX_RETRIES = 2;
const GLITCH = /tool_use_failed|tool call validation failed|failed to call a function|failed to parse tool call/i;

export function isToolCallGlitch(e: unknown): boolean {
  if (!e) return false;
  if (typeof e === "string") return GLITCH.test(e);
  const parts: string[] = [];
  if (e instanceof Error) parts.push(e.message);
  const body = (e as { responseBody?: unknown }).responseBody;
  if (typeof body === "string") parts.push(body);
  try {
    parts.push(JSON.stringify(e));
  } catch {
    /* circular: the message is enough */
  }
  return GLITCH.test(parts.join(" "));
}

/** A finished generation with neither text nor a tool call: nothing for the user, nothing to do. */
export function isEmptyAnswer(result: { content?: { type: string; text?: string }[]; finishReason?: string }): boolean {
  if (result.finishReason !== "stop") return false;
  return !(result.content ?? []).some((c) => c.type === "tool-call" || (c.type === "text" && !!c.text?.trim()));
}

type DoStream = Parameters<NonNullable<LanguageModelMiddleware["wrapStream"]>>[0]["doStream"];
type StreamResult = Awaited<ReturnType<DoStream>>;
type StreamPart = StreamResult["stream"] extends ReadableStream<infer P> ? P : never;

export const retryToolCallGlitches: LanguageModelMiddleware = {
  wrapGenerate: async ({ doGenerate }) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await doGenerate();
        if (attempt < MAX_RETRIES && isEmptyAnswer(result)) continue;
        return result;
      } catch (e) {
        if (attempt >= MAX_RETRIES || !isToolCallGlitch(e)) throw e;
      }
    }
  },

  wrapStream: async ({ doStream }) => {
    let retriesLeft = MAX_RETRIES;
    const open = async (): Promise<StreamResult> => {
      for (;;) {
        try {
          return await doStream();
        } catch (e) {
          if (retriesLeft <= 0 || !isToolCallGlitch(e)) throw e;
          retriesLeft--;
        }
      }
    };

    const first = await open();
    let current = first;
    const stream = new ReadableStream<StreamPart>({
      async start(controller) {
        try {
          for (;;) {
            const reader = current.stream.getReader();
            const held: StreamPart[] = [];
            let shown = false;
            let retry = false;
            let toolCall = false;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!shown && value.type === "error" && retriesLeft > 0 && isToolCallGlitch(value.error)) {
                retry = true;
                await reader.cancel().catch(() => {});
                break;
              }
              if (shown) {
                controller.enqueue(value);
                continue;
              }
              if (value.type === "tool-call") toolCall = true;
              if (value.type === "finish" && value.finishReason === "stop" && !toolCall && retriesLeft > 0) {
                retry = true; // empty answer: finished with no visible text and no tool call
                await reader.cancel().catch(() => {});
                break;
              }
              held.push(value);
              if (value.type === "text-delta" && value.delta.trim()) {
                shown = true;
                for (const p of held) controller.enqueue(p);
                held.length = 0;
              }
            }
            if (!retry) {
              for (const p of held) controller.enqueue(p);
              controller.close();
              return;
            }
            retriesLeft--;
            current = await open();
          }
        } catch (e) {
          controller.error(e);
        }
      },
    });
    return { ...first, stream };
  },
};

export function withGlitchRetry(model: LanguageModel): LanguageModel {
  if (typeof model === "string") return model;
  return wrapLanguageModel({ model, middleware: retryToolCallGlitches });
}
