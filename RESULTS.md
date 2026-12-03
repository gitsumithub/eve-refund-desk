# Local run results

| Requests handled without operator input | Approvals that waited | Duplicate refunds | Successful crash resumes |
| ---: | ---: | ---: | ---: |
| 13 (11 routine refunds, 2 duplicate entries skipped) | 5 | 0 | 2 of 2 on the persistent runtime |

One session handled all 20 queue entries. The two remaining requests parked in `ask_question` until the operator supplied their order IDs. The ledger contained 18 distinct refund IDs. The demo driver supplied fake operator replies only after observing the corresponding native eve interactions.

| Drill | Observed result |
| --- | --- |
| Kill during approval | R02 waited with zero refunds. After SIGKILL and restart, `approve` completed the original session and the ledger contained one $78 refund. |
| Kill after commit, before tool return | R01 was already durable when the process died. The original turn settled after restart and the ledger still contained one $12 refund. |
| Kill Ollama mid-reply | The proxy forwarded 226 bytes of streamed output before stopping the isolated Ollama process. eve reported `MODEL_CALL_FAILED` after three attempts. The delivery failed without a final reply, the session stayed open, and there were no refunds. This drill used Qwen3 4B. |
| One-token output cap | eve offered a budget interaction before starting its next model call. Sending `stop` cancelled the turn and left the ledger empty. |

[Two-minute replay of captured approval drill output](kill-and-resume.mp4) · [Friction log](FRICTION.md)
