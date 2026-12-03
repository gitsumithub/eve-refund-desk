import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";

const modelName = process.env.REFUND_MODEL ?? "qwen2.5:7b";
const ollama = createOpenAICompatible({
  name: "ollama",
  baseURL: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434/v1",
  includeUsage: true,
  transformRequestBody: (body) => ({
    ...body,
    temperature: 0,
    ...(modelName.startsWith("qwen3:") ? { reasoning_effort: "none" } : {}),
  }),
});

export default defineAgent({
  model: ollama(modelName),
  modelContextWindowTokens: 4096,
  defaultTools: false,
  limits: {
    sessionUsage: ({ window }) =>
      window.outputTokens >= Number(process.env.REFUND_OUTPUT_CAP ?? 12000),
  },
});
