import { writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { commitRefund, lookup, openLedger } from "../../ledger.mjs";

export default defineTool({
  description: "Issue a fake refund using canonical order data. Use only after lookup verifies the order.",
  inputSchema: z.object({ requestId: z.string() }),
  approval: ({ toolInput }) => {
    if (typeof toolInput?.requestId !== "string") return "denied";
    using db = openLedger();
    const order = lookup(db, toolInput.requestId);
    if (order.status === "already refunded") return "not-applicable";
    if (order.status !== "verified") return "denied";
    return order.reviewRequired ? "user-approval" : "not-applicable";
  },
  async execute({ requestId }) {
    using db = openLedger();
    const result = commitRefund(db, requestId);
    if (result.status === "refunded" && process.env.REFUND_CRASH_MARKER) {
      writeFileSync(process.env.REFUND_CRASH_MARKER, requestId);
      await setTimeout(60_000);
    }
    return result;
  },
});
