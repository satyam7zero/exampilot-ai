/** Chooses the AI provider from environment variables. Keys stay on the server. */
import type { AiStatus } from "@/lib/types";
import { createGeminiProvider } from "./gemini";
import { createOpenAICompatibleProvider } from "./openai-compatible";
import type { AIProvider } from "./provider";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface AiSetup {
  status: AiStatus;
  /** Writes questions and reports. Null in demo mode. */
  writer: AIProvider | null;
  /** Checks questions and marks answers. */
  marker: AIProvider | null;
}

export function aiSetup(env: Record<string, string | undefined> = process.env): AiSetup {
  const value = (name: string) => env[name]?.trim() || "";
  const demo = (reason: string): AiSetup => ({
    status: { mode: "demo", provider: "Demo", model: "sample data", evalModel: "keyword match", reason },
    writer: null,
    marker: null,
  });

  const forced = value("AI_PROVIDER").toLowerCase();
  if (forced === "demo") return demo("AI_PROVIDER is set to demo.");
  if (forced && forced !== "gemini" && forced !== "openai") return demo(`Unknown AI_PROVIDER "${forced}". Use gemini, openai or demo.`);
  const choice = forced || (value("GEMINI_API_KEY") ? "gemini" : value("AI_API_KEY") ? "openai" : "");
  if (!choice) return demo("No AI API key is configured.");

  const isGemini = choice === "gemini";
  const apiKey = value(isGemini ? "GEMINI_API_KEY" : "AI_API_KEY");
  if (!apiKey) return demo(`${isGemini ? "GEMINI_API_KEY" : "AI_API_KEY"} is empty.`);
  const model = isGemini ? value("GEMINI_MODEL") || DEFAULT_GEMINI_MODEL : value("AI_MODEL");
  if (!model) return demo("AI_MODEL is empty. Set the model name for your provider.");
  const evalModel = value(isGemini ? "GEMINI_EVAL_MODEL" : "AI_EVAL_MODEL") || model;
  const baseUrl = value(isGemini ? "GEMINI_BASE_URL" : "AI_BASE_URL") || undefined;
  const create = isGemini ? createGeminiProvider : createOpenAICompatibleProvider;
  const writer = create({ apiKey, model, baseUrl });
  return {
    status: { mode: "live", provider: writer.name, model, evalModel, reason: "" },
    writer,
    marker: evalModel === model ? writer : create({ apiKey, model: evalModel, baseUrl }),
  };
}
