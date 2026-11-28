/** HTTP for AI providers: timeouts, retries, rate limits and readable errors. */
import { AIError } from "./provider";

const MAX_ATTEMPTS = 4;
const MAX_WAIT_MS = 65_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function suggestedWait(response: Response, body: string): number | null {
  const header = Number(response.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  // Gemini puts the delay in the error body, e.g. "retryDelay": "17s".
  const match = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(body);
  return match ? Number(match[1]) * 1000 : null;
}

export interface HttpFailure {
  status: number;
  body: string;
}

/**
 * POSTs JSON and returns the parsed reply. A 400 reply is returned to the caller
 * so that a provider can retry with a different request shape.
 */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  payload: unknown,
): Promise<{ ok: true; data: unknown } | { ok: false; failure: HttpFailure }> {
  const timeout = Number(process.env.AI_TIMEOUT_MS) || 120_000;
  const baseDelay = Number(process.env.AI_RETRY_BASE_MS) || 3000;

  for (let attempt = 1; ; attempt++) {
    const last = attempt >= MAX_ATTEMPTS;
    const backoff = baseDelay * 2 ** (attempt - 1);
    let response: Response;
    let body: string;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });
      body = await response.text();
    } catch (error) {
      const timedOut = (error as Error).name === "TimeoutError";
      if (attempt >= (timedOut ? 2 : MAX_ATTEMPTS)) {
        throw timedOut
          ? new AIError("AI_TIMEOUT", "The AI service took too long to reply. Try again, or choose fewer questions.")
          : new AIError("AI_NETWORK", "Could not reach the AI service. Check your internet connection and try again.");
      }
      await sleep(backoff);
      continue;
    }

    if (response.ok) {
      try {
        return { ok: true, data: JSON.parse(body) };
      } catch {
        if (last) throw new AIError("AI_INVALID_OUTPUT", "The AI service sent an unreadable reply. Please try again.");
        await sleep(backoff);
        continue;
      }
    }

    const status = response.status;
    console.error(`AI request failed with HTTP ${status}: ${body.slice(0, 600)}`);
    if (status === 401 || status === 403 || (status === 400 && /api[ _-]?key/i.test(body))) {
      throw new AIError("AI_AUTH", "The AI service rejected the API key. Check the key in your .env.local file and restart the app.");
    }
    if (status === 429) {
      const daily = /per ?day|daily|insufficient_quota/i.test(body);
      const wait = suggestedWait(response, body) ?? backoff * 2;
      if (daily || last || wait > MAX_WAIT_MS) {
        throw new AIError(
          "AI_RATE_LIMIT",
          daily
            ? "The AI usage quota for this API key is used up. Try again after it resets, or use another key."
            : "The AI service is rate limiting requests. Wait a minute and try again.",
        );
      }
      await sleep(wait);
      continue;
    }
    if (status >= 500 || status === 408) {
      if (last) throw new AIError("AI_SERVER", "The AI service is temporarily unavailable. Please try again shortly.");
      await sleep(backoff);
      continue;
    }
    if (status === 404) {
      throw new AIError("AI_REQUEST", "The AI model or address was not found. Check the model name in your .env.local file.");
    }
    if (status === 400 || status === 422) return { ok: false, failure: { status, body } };
    throw new AIError("AI_REQUEST", `The AI service refused the request (HTTP ${status}).`);
  }
}

export function requestRejected(failure: HttpFailure): AIError {
  const tooLong = /token|context length|too (long|large)/i.test(failure.body);
  return new AIError(
    "AI_REQUEST",
    tooLong
      ? "The selected material is too large for the AI model. Narrow the page range or lower SOURCE_MAX_CHARS."
      : "The AI service rejected the request. Check the model name and settings; details are in the server log.",
  );
}
