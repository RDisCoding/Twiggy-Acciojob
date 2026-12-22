import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Tool as McpTool } from "@modelcontextprotocol/sdk/types.js";
import type { Ctx } from "@/core/context";
import { buildMcpServer } from "@/mcp/server";

export type McpCallResult = { ok: true; data: Record<string, unknown> } | { ok: false; error: { code: string; message: string; hint?: string; [k: string]: unknown } };

/**
 * Genie talks to the exact same MCP server that Claude Desktop or Cursor use: same tools,
 * schemas and guardrails. It connects in-process (linked in-memory transport) instead of
 * looping back over HTTP, which saves a network hop per tool call.
 */
export async function connectGenieMcp(ctx: Ctx, source: "genie" | "eval" = "genie") {
  const server = buildMcpServer(ctx, { source });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "genie", version: "1.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();

  async function call(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const res = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: { type: string; text?: string }[];
    };
    const text = res.content?.find((c) => c.type === "text")?.text;
    if (res.isError) {
      try {
        return { ok: false, error: JSON.parse(text ?? "{}").error };
      } catch {
        return { ok: false, error: { code: "ERROR", message: text ?? "Tool failed" } };
      }
    }
    return { ok: true, data: res.structuredContent ?? (text ? JSON.parse(text) : {}) };
  }

  return {
    tools: tools as McpTool[],
    instructions: client.getInstructions() ?? "",
    call,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

export type GenieMcp = Awaited<ReturnType<typeof connectGenieMcp>>;
