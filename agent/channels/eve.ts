import { timingSafeEqual } from "node:crypto";
import { localDev } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";

export default eveChannel({
  auth: [
    (request) => {
      const secret = process.env.REFUND_DESK_TOKEN;
      if (!secret) return null;
      const supplied = Buffer.from(request.headers.get("authorization") ?? "");
      const expected = Buffer.from(`Bearer ${secret}`);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
      return { authenticator: "refund-desk", principalId: "local-operator", principalType: "user" };
    },
    localDev(),
  ],
});
