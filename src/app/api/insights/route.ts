import { buildInsights } from "@/lib/analytics";
import { aiSetup } from "@/server/ai";
import { listExams, summarize } from "@/server/exams/service";
import { handle } from "@/server/http";
import { getProfile } from "@/server/library";

export const dynamic = "force-dynamic";

/** Everything the dashboard, analytics and revision pages show. */
export const GET = () =>
  handle(async () => {
    const [exams, profile] = await Promise.all([listExams(), getProfile()]);
    const ai = aiSetup().status;
    const insights = buildInsights(exams, { includeDemo: ai.mode === "demo" });
    return {
      profile,
      ai,
      insights,
      exams: exams.map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  });
