import { interpretSetup } from "@/server/exams/setup";
import { setupSchema } from "@/server/exams/validation";
import { handle, readBody } from "@/server/http";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Reads the student's description and returns the summary to confirm. Nothing is saved. */
export const POST = (request: Request) => handle(async () => interpretSetup(await readBody(request, setupSchema)));
