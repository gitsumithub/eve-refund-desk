# Local run results

| Requests handled without operator input | Approvals that waited | Duplicate refunds | Successful crash resumes |
| ---: | ---: | ---: | ---: |
| 13 (11 routine refunds, 2 duplicate entries skipped) | 5 | 0 | 2 of 2 on the persistent runtime |

One session handled all 20 queue entries. The two remaining requests parked in `ask_question` until the operator supplied their order IDs. The ledger contained 18 distinct refund IDs. The demo driver supplied fake operator replies only after observing the corresponding native eve interactions.

| Drill | Observed result |
| --- | --- |
| Kill during approval | R02 waited with zero refunds. After SIGKILL and restart, `approve` completed the original session and the ledger contained one $78 refund. |
| Kill after commit, before tool return | R01 was already durable when the process died. The original turn settled after restart and the ledger still contained one $12 refund. |
| Kill and restart Ollama mid-reply | The proxy forwarded 226 bytes before killing the isolated Qwen3 4B server mid-stream. eve reported `MODEL_CALL_FAILED` after three attempts and kept the session open. After restarting Ollama and waiting ten seconds, the original delivery still reported `failed`. The ledger stayed empty. |
| One-token output cap | eve offered a budget interaction before starting its next model call. Sending `stop` cancelled the turn and left the ledger empty. |

The original delivery stayed failed in both retests. I then sent a new delivery in the same session after each restart: the original 20-sentence prompt in the first run and a one-sentence health probe in the second. Neither produced a final reply within the 150-second client observation window. Both retests used the same local provider and model.

**Warmed control.** After restarting the same isolated Ollama server, a direct `ollama run` warmed Qwen3 4B in 29.1 seconds. The original delivery still showed `failed`. The same one-sentence probe completed in 28.4 seconds in a fresh session and 142.8 seconds in the interrupted session. The latter reply included the explanation requested by the earlier prompt as well as the new confirmation. Both sessions used the same model and server. The ledger stayed empty. This run showed a slower response from the interrupted session, with completion in both sessions.

[Two-minute replay of captured approval drill output](kill-and-resume.mp4) · [Friction log](FRICTION.md)
