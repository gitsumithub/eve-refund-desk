import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";

const ollama = createOpenAICompatible({
  name: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434/v1",
  includeUsage: true,
  transformRequestBody: (body) => ({ ...body, temperature: 0 }),
});

export default defineAgent({
  model: ollama(process.env.REFUND_MODEL ?? "qwen2.5:7b"),
  modelContextWindowTokens: 4096,
  defaultTools: false,
  limits: {
    sessionUsage: ({ window }) =>
      window.outputTokens >= Number(process.env.REFUND_OUTPUT_CAP ?? 12000),
  },
});
