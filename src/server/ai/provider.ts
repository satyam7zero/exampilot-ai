import { AppError } from "../errors";

export type Purpose = "interpret" | "outline" | "coverage" | "generate" | "audit" | "evaluate" | "report";

export interface JsonRequest {
  purpose: Purpose;
  system: string;
  prompt: string;
  /** JSON Schema describing the response. */
  schema: Record<string, unknown>;
}

export interface JsonResponse {
  text: string;
  /** The model stopped because it ran out of output space. */
  truncated: boolean;
}

/** To support another AI service, implement this interface and register it in index.ts. */
export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generateJson(request: JsonRequest): Promise<JsonResponse>;
}

export type AIErrorCode =
  | "AI_AUTH"
  | "AI_RATE_LIMIT"
  | "AI_NETWORK"
  | "AI_TIMEOUT"
  | "AI_SERVER"
  | "AI_REQUEST"
  | "AI_BLOCKED"
  | "AI_INVALID_OUTPUT";

export class AIError extends AppError {
  constructor(code: AIErrorCode, message: string, details?: unknown) {
    super(code, message, code === "AI_RATE_LIMIT" ? 429 : 502, details);
    this.name = "AIError";
  }
}
