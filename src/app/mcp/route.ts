import { handleMcpOptions, handleMcpOther, handleMcpPost } from "@/mcp/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    return await handleMcpPost(req);
  } catch (e) {
    console.error("[mcp] request failed", e);
    return Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }, { status: 500 });
  }
}

export const GET = handleMcpOther;
export const DELETE = handleMcpOther;
export const OPTIONS = handleMcpOptions;
