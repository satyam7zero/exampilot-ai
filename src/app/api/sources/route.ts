import { MAX_UPLOAD_BYTES } from "@/lib/constants";
import { AppError } from "@/server/errors";
import { assertSameOrigin, handle } from "@/server/http";
import { addSource, summarizeSource } from "@/server/library";
import { repository } from "@/server/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export const GET = () =>
  handle(async () =>
    (await repository().sources.list()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(summarizeSource),
  );

export const POST = (request: Request) =>
  handle(async () => {
    assertSameOrigin(request);
    if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES + 1024 * 1024) {
      throw new AppError("SOURCE_TOO_LARGE", `Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`, 413);
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new AppError("INVALID_INPUT", "The upload was incomplete. Please try again.");
    }
    const file = form.get("file");
    if (!file || typeof file === "string") throw new AppError("INVALID_INPUT", "Choose a file to upload.");
    return addSource(file.name, Buffer.from(await file.arrayBuffer()));
  });
