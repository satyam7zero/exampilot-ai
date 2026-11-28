import { AIError, type AIProvider, type JsonRequest } from "./provider";
import { postJson, requestRejected } from "./request";

interface GeminiReply {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
}

export function createGeminiProvider(options: { apiKey: string; model: string; baseUrl?: string }): AIProvider {
  const base = (options.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  return {
    name: "Google Gemini",
    model: options.model,
    async generateJson(request: JsonRequest) {
      const url = `${base}/models/${encodeURIComponent(options.model)}:generateContent`;
      const headers = { "x-goog-api-key": options.apiKey };
      const payload = (generationConfig: Record<string, unknown>) => ({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: { maxOutputTokens: 32768, ...generationConfig },
      });

      let result = await postJson(url, headers, payload({ responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: request.schema } } }));
      // Some models only accept the earlier names for structured output.
      if (!result.ok && /responseFormat|response_format|mimeType|mime_type|unknown name/i.test(result.failure.body)) {
        result = await postJson(url, headers, payload({ responseMimeType: "application/json", responseJsonSchema: request.schema }));
      }
      if (!result.ok) throw requestRejected(result.failure);

      const reply = result.data as GeminiReply;
      if (reply.promptFeedback?.blockReason) {
        throw new AIError("AI_BLOCKED", "The AI service blocked this request. Try different pages or topics.");
      }
      const candidate = reply.candidates?.[0];
      const text = (candidate?.content?.parts ?? [])
        .filter((p) => !p.thought)
        .map((p) => p.text ?? "")
        .join("");
      const finish = candidate?.finishReason ?? "";
      if (!text) {
        if (/SAFETY|RECITATION|BLOCKLIST|PROHIBITED|SPII/.test(finish)) {
          throw new AIError("AI_BLOCKED", `The AI service withheld its reply (${finish.toLowerCase()}). Try different pages or topics.`);
        }
        throw new AIError("AI_INVALID_OUTPUT", "The AI service returned an empty reply. Please try again.");
      }
      return { text, truncated: finish === "MAX_TOKENS" };
    },
  };
}
