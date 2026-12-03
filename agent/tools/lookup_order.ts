import { defineTool } from "eve/tools";
import { z } from "zod";
import { lookup, openLedger } from "../../ledger.mjs";

export default defineTool({
  description: "Read the fake order and refund status for a request ID.",
  inputSchema: z.object({ requestId: z.string() }),
  async execute({ requestId }) {
    using db = openLedger({ readOnly: true });
    const order = lookup(db, requestId);
    return order.status === "verified"
      ? { status: order.status, requestId, orderId: order.orderId }
      : order;
  },
});
