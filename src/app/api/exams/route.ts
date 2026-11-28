import { configSchema } from "@/server/exams/validation";
import { createExam, listExams, summarize } from "@/server/exams/service";
import { handle, readBody } from "@/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = () =>
  handle(async () => (await listExams()).map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));

/** Generates a complete examination. Only the id is returned: questions are fetched without answers. */
export const POST = (request: Request) =>
  handle(async () => ({ id: (await createExam(await readBody(request, configSchema))).id }));
