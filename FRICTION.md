# Friction log

Times are Eastern. Earlier checks are identified by their original test.

| Time | Friction | Fix or finding |
| --- | --- | --- |
| 00:40–00:42 and 00:53 | The quickstart runtime returned healthy after SIGKILL, but `eve dev --resume` rejected the parked session as inactive. The in-process run had no persistent workflow database. | Both crash drills recovered on the same built app with `eve start`, using `.eve/.workflow-data`. Each left one ledger row. Add a durability quickstart that starts here, so a healthy dev restart does not give a false negative. |
| Initial Jaccard smoke test | `jaccard init` on CLI 0.15.0 returned `not signed in` even with `--no-key`. | Used the public npm package `eve@1.7.0` directly and local Ollama. |
| Dec 3, 00:29–00:31 | The older approval and limit examples were ambiguous against 1.7.0. | Checked the docs bundled with 1.7.0. The tool policy returns `user-approval` or `not-applicable`. The budget is `limits.sessionUsage({ window })` with `window.outputTokens`. |
| 00:31–00:33 | The generated development environment installs an optional sandbox dependency on first use. | Pinned `just-bash` in the lockfile, so a subsequent clone installs it up front. |
| 00:32–00:34 | The first crash harness sat at its readiness gate while the server printed “ready.” | Switched to a bounded HTTP health probe. The next attempt connected and created a session. |
| 00:34–00:36 | Qwen3 emitted long reasoning streams when the OpenAI-compatible request used the native Ollama field `think: false`. Several exploratory drills competed for the same local runner, and the first commit attempt missed its timeout. | Switched to the compatibility endpoint's `reasoning_effort` field and stopped stale runs. |
| 00:35–00:37 | The returned session handle exposes `id`; the delivery result exposes `sessionId`. Interaction choices live under `interaction.request`. | Read the 1.7.0 declarations and updated the harness. |
| 00:37–00:40 | Ollama rejected the installed Gemma 3 4B model with `does not support tools`. Qwen3 4B called tools but was still slow for these short decisions. | Used Qwen2.5 7B for the queue and approval drills. |
| 00:45–00:49 | Qwen sometimes printed that a refund was approved or asked for an order ID in plain text, with no corresponding tool event. | Removed the risk decision from the model-visible lookup response. The desk verifies success against SQLite and retries missing calls explicitly. |
| 00:47–00:50 | The built app warned that it had no sandbox provider, and its session route returned 401. | Explicitly selected just-bash and added a locally generated bearer token for the built server. |
| 00:50–00:51 | `eve start` spawns a separate HTTP server. A first attempt left an old child listening on the drill port, so a readiness probe hit the wrong run. | Launch the server in its own process group and kill that group. |
| 01:10 | The full queue showed two model omissions at the missing-order prompts. | Explicit retry prompted a real `ask_question` call each time. Both parked, then proceeded after the fixture answer. |
| 00:55–01:12 | The first quickstart timing collided with concurrent drills and video work. It took 398 seconds from server launch to first verified refund. | After those jobs finished, the same fresh clone reached its first verified refund in 45 seconds from server launch. Clone plus install had taken 25 seconds. Both used a cached Ollama model. |
| 01:18–01:24 | Restarting the isolated Ollama process left the original eve delivery failed in both retests. | Rechecked the same delivery after restart. Two fresh deliveries in the same session also timed out at the client after 150 seconds. See [results](RESULTS.md). |
