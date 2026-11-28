import { parseModelJson } from "./json";
import { AIError, type AIProvider, type JsonRequest } from "./provider";

/** Asks the model for JSON and retries once when the reply cannot be read at all. */
export async function askJson(provider: AIProvider, request: JsonRequest): Promise<Record<string, unknown>> {
  let truncated = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const reply = await provider.generateJson(
      attempt === 1
        ? request
        : { ...request, prompt: `${request.prompt}\n\nYour previous reply was not valid JSON. Reply with valid JSON only, and keep it concise.` },
    );
    truncated = reply.truncated;
    const value = parseModelJson(reply.text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  }
  throw new AIError(
    "AI_INVALID_OUTPUT",
    truncated
      ? "The AI reply was cut off before it was complete. Try fewer questions."
      : "The AI replied in an unexpected format twice. Please try again.",
  );
}

export const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
