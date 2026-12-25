import { startConversation } from "@/agent/conversations";
import { withAuth } from "@/lib/http";

export const runtime = "nodejs";

/** "New chat" and log-in: starts a new, empty Genie conversation and empties the cart (see startConversation). */
export const POST = withAuth(async (ctx) => Response.json({ id: await startConversation(ctx) }, { status: 201 }));
