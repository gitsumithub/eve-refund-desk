# eve refund desk

A local refund queue using eve 1.7.0, Ollama, and SQLite. Every request and payment is fictional. One eve session handles the 20 queue entries, including two duplicates. SQLite is the simulated payment system.

## First run

With Node.js 24+ and Ollama installed and running, clone the repo and run:

```sh
git clone https://github.com/gitsumithub/eve-refund-desk.git
cd eve-refund-desk
npm ci
ollama pull qwen2.5:7b
npm run dev
```

In a second terminal in the same directory:

```sh
npm run desk
```

The first request is routine. Later prompts accept `approve` or `deny`; the two missing order IDs are `O04` and `O11`. Run `npm run desk -- --demo` to supply the fixture answers automatically. With Ollama installed and the model cached, the measured fresh-clone install took 25 seconds and a quiet server start through the first verified refund took 45 seconds. The first model download is 4.7 GB and depends on your connection. No Jaccard account, Docker, or model API key is required.

## What gets enforced

- `lookup_order` reads refund and order status. For missing IDs the agent calls eve's `ask_question`; the desk checks the operator's answer against the fixture before making the order available.
- `issue_refund` accepts a request ID. Code loads the canonical amount and flag and asks eve to gate anything strictly over $50 or flagged. The model cannot supply its own price or risk flag.
- An SQLite primary key and atomic insert protect against replays, including a process death after commit. This guarantee applies to the local ledger. A real payment provider would need its own idempotency key.
- The default output-token budget is 12,000 per window. eve checks usage between model calls and offers **Continue** or **Stop** when the budget is reached. The call that crosses the threshold can finish.

Use `REFUND_LEDGER` in both terminals to start with a fresh ledger or inspect a separate run. The default is `state/refunds.sqlite`. The fake payment ledger and eve's workflow snapshots are both local. The quickstart uses `eve dev` for fast iteration. For a crash-recoverable run, build once and start eve with its persistent local Workflow World:

```sh
npm run build
export REFUND_DESK_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
npm start
```

Set the same `REFUND_DESK_TOKEN` in the desk terminal before running `npm run desk`. This is a locally generated bearer token. After a server crash, restart with `npm start` from the same directory and keep the existing desk process and token. The workflows live under `.eve/.workflow-data`. Starting the desk CLI again creates a fresh queue session and uses the existing ledger to deduplicate earlier work.

## Failure drills

Run each command from the repo root. Each drill uses a temporary project, a clean ledger, and loopback ports. The model drill starts and kills its own Ollama process.

```sh
npm run drill -- approval
npm run drill -- commit
ollama pull qwen3:4b
npm run drill -- model
npm run drill -- limit
```

- **Approval** waits for the native eve approval prompt, checks the ledger is empty, kills eve with SIGKILL, restarts the same build with `eve start`, and sends `approve` to the same session.
- **Commit** waits until the refund is durable and the tool is still in flight, then SIGKILLs eve. It checks the replay and ledger after recovery.
- **Model** interrupts an isolated Ollama server after its first streamed text chunk. The harness records the failed delivery, restarts Ollama, warms the model with a direct `ollama run`, checks the original delivery again, and times the same one-sentence probe in a fresh session and the interrupted session.
- **Limit** sets the output cap to one token, observes the budget interaction, sends `stop`, and checks the ledger.

See the [results](RESULTS.md), [friction log](FRICTION.md), and [two-minute approval replay](kill-and-resume.mp4).
