import { Client } from "eve/client";
import { createInterface } from "node:readline/promises";
import { lookup, openLedger, queue, recordClarification } from "../ledger.mjs";

const token = process.env.REFUND_DESK_TOKEN;
const client = new Client({
  baseUrl: process.env.REFUND_URL ?? "http://127.0.0.1:17402",
  ...(token ? { auth: { bearer: token } } : {}),
});
const auto = process.argv.includes("--demo");
const terminal = auto ? null : createInterface({ input: process.stdin, output: process.stdout });
using db = openLedger();
const paid = db.prepare("SELECT 1 FROM refunds WHERE request_id = ?");
const counts = { routine: 0, approvals: 0, questions: 0, duplicates: 0, denied: 0, unresolved: 0 };

async function answerInput(session, row, result) {
  const interaction = result.interactions[0];
  if (!interaction) throw new Error("Awaiting input without an interaction");
  const { request, call, interactionId } = interaction;
  console.log(row.id, request.kind, request.prompt);
  if (request.kind === "approval" && call?.name === "issue_refund" && call.input?.requestId === row.id) {
    counts.approvals++;
    const order = lookup(db, row.id);
    console.log(`Order ${order.orderId} · $${(row.amountCents / 100).toFixed(2)} · flagged: ${row.flagged}`);
    let choice = auto ? "approve" : "";
    while (!["approve", "deny"].includes(choice)) {
      choice = (await terminal.question("Approve or deny? ")).trim().toLowerCase();
    }
    const next = await session.respond([{ interactionId, optionId: choice }]);
    return { result: await next.result(), denied: choice === "deny" };
  }
  if (request.kind === "question" && call?.name === "ask_question" && lookup(db, row.id).status === "missing order ID") {
    counts.questions++;
    let answer = auto ? { R04: "O04", R11: "O11" }[row.id] : "";
    while (!recordClarification(db, row.id, answer)) {
      if (auto) throw new Error(`Missing fixture answer for ${row.id}`);
      answer = (await terminal.question("Order ID? ")).trim();
    }
    const next = await session.respond([{ interactionId, text: answer }]);
    return { result: await next.result(), denied: false };
  }
  throw new Error(`Queue paused on ${request.kind} at ${row.id}. Session ${session.id}.`);
}

async function handleRow(session, row) {
  const existed = Boolean(paid.get(row.id));
  let neededHelp = false;
  let prompt = `Process request ${row.id} now.`;
  for (let attempt = 0; attempt < 3; attempt++) {
    let result = await (await session.send(prompt)).result();
    let denied = false;
    while (result.status === "awaiting-input") {
      neededHelp = true;
      const next = await answerInput(session, row, result);
      result = next.result;
      denied ||= next.denied;
    }
    if (denied) return "denied";
    if (result.status !== "completed") throw new Error(`${row.id}: ${result.error?.message ?? result.status}`);
    if (existed) return "duplicates";
    if (paid.get(row.id)) return neededHelp ? "reviewed" : "routine";
    const nextTool = lookup(db, row.id).status === "missing order ID" ? "ask_question" : "issue_refund";
    console.log(row.id, "No ledger entry. Retrying with", nextTool);
    prompt = `For request ${row.id}, call the ${nextTool} tool now. Use a tool call, then wait for its result.`;
  }
  return "unresolved";
}

try {
  await client.health();
  const { session } = await client.sessions.create();
  console.log("Session", session.id);
  for (const row of queue) {
    const outcome = await handleRow(session, row);
    console.log(row.id, outcome);
    if (outcome !== "reviewed") counts[outcome]++;
  }
  console.log(JSON.stringify(counts));
  if (counts.unresolved) process.exitCode = 1;
} finally {
  terminal?.close();
}
