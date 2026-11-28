/** Works with OpenAI and services that copy its chat API (Groq, OpenRouter, Ollama and others). */
import { AIError, type AIProvider, type JsonRequest } from "./provider";
import { postJson, requestRejected } from "./request";

interface ChatReply {
  choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }[];
}

export function createOpenAICompatibleProvider(options: { apiKey: string; model: string; baseUrl?: string }): AIProvider {
  const base = (options.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  return {
    name: "OpenAI-compatible",
    model: options.model,
    async generateJson(request: JsonRequest) {
      const url = `${base}/chat/completions`;
      const headers = { authorization: `Bearer ${options.apiKey}` };
      const payload = {
        model: options.model,
        messages: [
          { role: "system", content: request.system },
          {
            role: "user",
            content: `${request.prompt}\n\nReply with only a JSON object that follows this JSON Schema:\n${JSON.stringify(request.schema)}`,
          },
        ],
      };
      let result = await postJson(url, headers, { ...payload, response_format: { type: "json_object" } });
      if (!result.ok && /response_format|json_object|json_validate/i.test(result.failure.body)) {
        result = await postJson(url, headers, payload);
      }
      if (!result.ok) throw requestRejected(result.failure);
      const choice = (result.data as ChatReply).choices?.[0];
      const text = choice?.message?.content ?? "";
      if (!text) {
        if (choice?.message?.refusal || choice?.finish_reason === "content_filter") {
          throw new AIError("AI_BLOCKED", "The AI service withheld its reply. Try different pages or topics.");
        }
        throw new AIError("AI_INVALID_OUTPUT", "The AI service returned an empty reply. Please try again.");
      }
      return { text, truncated: choice?.finish_reason === "length" };
    },
  };
}
