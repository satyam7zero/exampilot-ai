import { submitExam, viewOf } from "@/server/exams/service";
import { answersSchema } from "@/server/exams/validation";
import { handle, readBody, type Params } from "@/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const POST = (request: Request, { params }: Params) =>
  handle(async () => viewOf(await submitExam((await params).id, (await readBody(request, answersSchema)).answers)));
