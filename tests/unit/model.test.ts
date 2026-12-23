import { afterEach, describe, expect, it, vi } from "vitest";
import { getModel, serviceName } from "@/agent/model";

const KEYS = ["LLM_PROVIDER", "LLM_MODEL", "LLM_BASE_URL", "LLM_API_KEY", "GROQ_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "OPENROUTER_API_KEY"];

function env(values: Record<string, string>) {
  for (const k of KEYS) vi.stubEnv(k, values[k] ?? "");
}

afterEach(() => vi.unstubAllEnvs());

describe("model selection", () => {
  it("picks the provider from whichever API key is set", () => {
    env({ GOOGLE_GENERATIVE_AI_API_KEY: "g" });
    expect(getModel().info).toEqual({ provider: "google", modelId: "gemini-2.5-flash" });
    env({ GROQ_API_KEY: "q" });
    expect(getModel().info).toEqual({ provider: "groq", modelId: "openai/gpt-oss-120b" });
  });

  it("uses an OpenAI-compatible service when LLM_BASE_URL is set, named after the service", () => {
    env({ LLM_BASE_URL: "https://api.cerebras.ai/v1", LLM_API_KEY: "k", LLM_MODEL: "gpt-oss-120b", GROQ_API_KEY: "q" });
    expect(getModel().info).toEqual({ provider: "cerebras", modelId: "gpt-oss-120b" });
  });

  it("explains what is missing", () => {
    env({ LLM_BASE_URL: "https://api.mistral.ai/v1", LLM_API_KEY: "k" });
    expect(() => getModel()).toThrow(/LLM_MODEL/);
    env({});
    expect(() => getModel()).toThrow(/GROQ_API_KEY/);
  });

  it("names services from their base URL", () => {
    expect(serviceName("https://integrate.api.nvidia.com/v1")).toBe("nvidia");
    expect(serviceName("https://api.together.xyz/v1")).toBe("together");
    expect(serviceName("https://api.deepseek.com")).toBe("deepseek");
    expect(serviceName("not a url")).toBe("openai-compatible");
  });
});
