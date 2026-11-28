import { AppError } from "@/server/errors";
import { assertSameOrigin, handle, type Params } from "@/server/http";
import { repository } from "@/server/storage";

export const dynamic = "force-dynamic";

const missing = () => new AppError("NOT_FOUND", "This source no longer exists.", 404);

/** Full extracted text, so the student can check what the examiner will read. */
export const GET = (_request: Request, { params }: Params) =>
  handle(async () => {
    const source = await repository().sources.get((await params).id);
    if (!source) throw missing();
    return source;
  });

export const DELETE = (request: Request, { params }: Params) =>
  handle(async () => {
    assertSameOrigin(request);
    if (!(await repository().sources.delete((await params).id))) throw missing();
  });
