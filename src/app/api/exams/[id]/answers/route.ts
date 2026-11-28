import { saveAnswers } from "@/server/exams/service";
import { answersSchema } from "@/server/exams/validation";
import { handle, readBody, type Params } from "@/server/http";

export const dynamic = "force-dynamic";

/** Auto-save. Replies with nothing but success: no feedback during an examination. */
export const PUT = (request: Request, { params }: Params) =>
  handle(async () => saveAnswers((await params).id, (await readBody(request, answersSchema)).answers));
