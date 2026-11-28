import { loadExam, viewOf } from "@/server/exams/service";
import { AppError } from "@/server/errors";
import { assertSameOrigin, handle, type Params } from "@/server/http";
import { repository } from "@/server/storage";

export const dynamic = "force-dynamic";

export const GET = (_request: Request, { params }: Params) => handle(async () => viewOf(await loadExam((await params).id)));

export const DELETE = (request: Request, { params }: Params) =>
  handle(async () => {
    assertSameOrigin(request);
    if (!(await repository().exams.delete((await params).id))) {
      throw new AppError("NOT_FOUND", "This examination does not exist.", 404);
    }
  });
