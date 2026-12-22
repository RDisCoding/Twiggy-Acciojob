import { trackOrder } from "@/core/orders/orders";
import { authenticate, errorResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Server-Sent Events: pushes the order every time its status changes, until DELIVERED or
 * CANCELLED (or the function's time limit; the browser's EventSource reconnects by itself).
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let ctx;
  try {
    ctx = await authenticate(req);
  } catch (e) {
    return errorResponse(e);
  }
  const { id } = await params;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let last = "";
      const deadline = Date.now() + 280_000;
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        while (!req.signal.aborted && Date.now() < deadline) {
          const order = await trackOrder(ctx, { order_id: id });
          if (order.status !== last) {
            send("status", order);
            last = order.status;
          }
          if (order.status === "DELIVERED" || order.status === "CANCELLED") break;
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch (e) {
        send("error", { message: e instanceof Error ? e.message : "stream failed" });
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
