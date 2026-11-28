export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      cache: "no-store",
      ...(json !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(json) } : {}),
    });
  } catch {
    throw new ApiError("Could not reach the ExamPilot server. Check your connection and that the app is still running.", "NETWORK", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const error = body?.error;
    throw new ApiError(
      error?.message ?? `The request failed (HTTP ${response.status}). Please try again.`,
      error?.code ?? "UNKNOWN",
      response.status,
      error?.details,
    );
  }
  return body as T;
}
