import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from "ai";
import { prepareGenieTurn } from "@/agent/genie";
import { dropOldToolResults } from "@/agent/genie-tools";
import { getModel } from "@/agent/model";
import { GENIE_MAX_STEPS, GENIE_TEMPERATURE } from "@/agent/settings";
import { authenticate, clientIp, errorResponse, rateLimit } from "@/lib/http";
import { DomainError } from "@/core/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function textOf(m: UIMessage | undefined): string {
  return (m?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
}

export async function POST(req: Request) {
  let turn: Awaited<ReturnType<typeof prepareGenieTurn>> | undefined;
  try {
    const ctx = await authenticate(req);
    rateLimit(`chat:${ctx.userId}:${clientIp(req)}`, 30, 60_000);
    const body = (await req.json()) as { id?: string; messages?: UIMessage[] };
    // The full history is saved and used to count turns (the consent gate compares turn numbers),
    // but only the most recent messages are sent to the model.
    const messages = body.messages ?? [];
    if (!body.id || !messages.length) throw new DomainError("INVALID_INPUT", "id and messages are required.");
    let recent = messages.slice(-40);
    const firstUser = recent.findIndex((m) => m.role === "user");
    if (firstUser > 0) recent = recent.slice(firstUser); // some providers require the history to start with the user
    const userMessages = messages.filter((m) => m.role === "user");
    const lastUserText = textOf(userMessages.at(-1));
    const lastUserIndex = messages.lastIndexOf(userMessages.at(-1)!);
    const lastAssistantText = textOf(messages.slice(0, lastUserIndex).findLast((m) => m.role === "assistant"));

    turn = await prepareGenieTurn({
      db: ctx.db, userId: ctx.userId, conversationId: body.id, userTurn: userMessages.length, lastUserText, lastAssistantText,
    });
    const { model } = getModel();
    const t = turn;
    const result = streamText({
      model,
      system: t.system,
      // tools: lets earlier turns' results use the same compact model view as this turn's.
      messages: dropOldToolResults(convertToModelMessages(recent, { tools: t.tools })),
      tools: t.tools,
      ...(t.toolsOff ? { activeTools: [] } : {}),
      stopWhen: stepCountIs(GENIE_MAX_STEPS),
      temperature: GENIE_TEMPERATURE,
      onFinish: () => t.close(),
      onError: () => t.close(),
    });
    return result.toUIMessageStreamResponse({
      originalMessages: messages,
      messageMetadata: ({ part }) => (part.type === "finish" ? { constraints: t.state.ledger, pending: t.state.pending } : undefined),
      onFinish: async ({ messages: all }) => {
        await t.save(all, textOf(all.find((m) => m.role === "user")));
      },
    });
  } catch (e) {
    await turn?.close();
    if (e instanceof Error && /API_KEY|LLM_PROVIDER|LLM_BASE_URL|LLM_MODEL/.test(e.message)) {
      return Response.json({ error: { code: "LLM_NOT_CONFIGURED", message: e.message } }, { status: 503 });
    }
    return errorResponse(e);
  }
}
