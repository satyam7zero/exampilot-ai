import { aiSetup } from "@/server/ai";
import { handle } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = () => handle(async () => aiSetup().status);
