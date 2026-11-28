import { profileSchema } from "@/server/exams/validation";
import { handle, readBody } from "@/server/http";
import { getProfile } from "@/server/library";
import { repository } from "@/server/storage";

export const dynamic = "force-dynamic";

export const GET = () => handle(getProfile);
export const PUT = (request: Request) =>
  handle(async () => {
    await repository().profile.put(await readBody(request, profileSchema));
    return getProfile();
  });
