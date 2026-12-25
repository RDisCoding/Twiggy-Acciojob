import type { LanguageModel } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { withGlitchRetry } from "./retry";

export type ModelInfo = { provider: string; modelId: string };

const DEFAULT_MODELS: Record<string, string> = {
  google: "gemini-2.5-flash",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemini-2.5-flash",
};

/** LLM_PROVIDER if set, otherwise LLM_BASE_URL's service, otherwise the first provider whose API key is present. */
function defaultProvider(): string {
  if (process.env.LLM_PROVIDER) return process.env.LLM_PROVIDER;
  if (process.env.LLM_BASE_URL) return "openai-compatible";
  if (process.env.GROQ_API_KEY) return "groq";
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) return "google";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
  return "groq";
}

/**
 * The LLM behind Genie, chosen by env (LLM_PROVIDER, LLM_MODEL) so evals can compare models.
 * Wrapped so a garbled tool call from the provider is retried (see retry.ts).
 */
export function getModel(override?: Partial<ModelInfo>): { model: LanguageModel; info: ModelInfo } {
  const { model, info } = baseModel(override);
  return { model: withGlitchRetry(model), info };
}

function baseModel(override?: Partial<ModelInfo>): { model: LanguageModel; info: ModelInfo } {
  const provider = (override?.provider ?? defaultProvider()).toLowerCase();
  const modelId = override?.modelId ?? (process.env.LLM_MODEL || DEFAULT_MODELS[provider]);
  if (provider === "openai-compatible") return openAICompatible(modelId);
  if (!modelId) throw new Error(`Unknown LLM_PROVIDER "${provider}". Use groq, google, openrouter or openai-compatible.`);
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
      throw new Error(`Unknown LLM_PROVIDER "${provider}". Use groq, google, openrouter or openai-compatible.`);
  }
}

/**
 * Any service with an OpenAI-style /chat/completions API (Cerebras, Mistral, Together, DeepSeek, NVIDIA, …):
 * LLM_BASE_URL, LLM_API_KEY and LLM_MODEL. The provider is reported by the service's name, e.g. "cerebras".
 */
function openAICompatible(modelId: string | undefined): { model: LanguageModel; info: ModelInfo } {
  const baseURL = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  if (!baseURL) throw new Error("LLM_BASE_URL is not set (e.g. https://api.cerebras.ai/v1).");
  if (!apiKey) throw new Error("LLM_API_KEY is not set.");
  if (!modelId) throw new Error("LLM_MODEL is required with LLM_BASE_URL.");
  const provider = serviceName(baseURL);
  return { model: createOpenAICompatible({ name: provider, baseURL, apiKey }).chatModel(modelId), info: { provider, modelId } };
}

/** "https://api.cerebras.ai/v1" → "cerebras", "https://integrate.api.nvidia.com/v1" → "nvidia". */
export function serviceName(baseURL: string): string {
  try {
    const parts = new URL(baseURL).hostname.split(".").slice(0, -1);
    const name = parts.filter((p) => !["api", "integrate", "models", "www", "inference"].includes(p)).at(-1);
    return name || "openai-compatible";
  } catch {
    return "openai-compatible";
  }
}
