import { ZodError, type ZodType, type ZodTypeDef } from "zod";
import { AppError } from "./errors";

export type Params = { params: Promise<{ id: string }> };

/** Turns thrown errors into consistent JSON replies without leaking internals. */
export async function handle(task: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await task();
    return Response.json(result ?? { ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ error: { code: error.code, message: error.message, details: error.details } }, { status: error.status });
    }
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      const message = issue ? `${issue.message}${issue.path.length ? ` (${issue.path.join(".")})` : ""}` : "Invalid input.";
      return Response.json({ error: { code: "INVALID_INPUT", message } }, { status: 400 });
    }
    console.error(error);
    return Response.json(
      { error: { code: "SERVER_ERROR", message: "Something went wrong on the server. Please try again." } },
      { status: 500 },
    );
  }
}

/** Blocks other websites from changing data through the student's browser. */
export function assertSameOrigin(request: Request): void {
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError("FORBIDDEN", "Cross-site requests are not allowed.", 403);
  }
}

export async function readBody<T>(request: Request, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T> {
  assertSameOrigin(request);
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AppError("INVALID_INPUT", "Send the request as JSON.", 415);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new AppError("INVALID_INPUT", "The request body is not valid JSON.");
  }
  return schema.parse(body);
}
