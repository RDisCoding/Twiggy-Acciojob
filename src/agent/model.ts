import type { LanguageModel } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export type ModelInfo = { provider: string; modelId: string };

const DEFAULT_MODELS: Record<string, string> = {
  google: "gemini-2.5-flash",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemini-2.5-flash",
};

/** LLM_PROVIDER if set, otherwise the first provider whose API key is present. */
function defaultProvider(): string {
  if (process.env.LLM_PROVIDER) return process.env.LLM_PROVIDER;
  if (process.env.GROQ_API_KEY) return "groq";
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) return "google";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
  return "groq";
}

/** The LLM behind Genie, chosen by env (LLM_PROVIDER, LLM_MODEL) so evals can compare models. */
export function getModel(override?: Partial<ModelInfo>): { model: LanguageModel; info: ModelInfo } {
  const provider = (override?.provider ?? defaultProvider()).toLowerCase();
  const modelId = override?.modelId ?? (process.env.LLM_MODEL || DEFAULT_MODELS[provider]);
  if (!modelId) throw new Error(`Unknown LLM_PROVIDER "${provider}". Use google, groq or openrouter.`);
  switch (provider) {
    case "google": {
      const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      if (!apiKey) throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is not set.");
      return { model: createGoogleGenerativeAI({ apiKey })(modelId), info: { provider, modelId } };
    }
    case "groq": {
      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) throw new Error("GROQ_API_KEY is not set.");
      return { model: createGroq({ apiKey })(modelId), info: { provider, modelId } };
    }
    case "openrouter": {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set.");
      const openrouter = createOpenAICompatible({ name: "openrouter", baseURL: "https://openrouter.ai/api/v1", apiKey });
      return { model: openrouter.chatModel(modelId), info: { provider, modelId } };
    }
    default:
      throw new Error(`Unknown LLM_PROVIDER "${provider}". Use google, groq or openrouter.`);
  }
}
