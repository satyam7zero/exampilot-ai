import { startExam, viewOf } from "@/server/exams/service";
import { assertSameOrigin, handle, type Params } from "@/server/http";

export const dynamic = "force-dynamic";

export const POST = (request: Request, { params }: Params) =>
  handle(async () => {
    assertSameOrigin(request);
    return viewOf(await startExam((await params).id));
  });
