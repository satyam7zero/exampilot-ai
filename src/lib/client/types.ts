import type { Insights } from "@/lib/analytics";
import type { AiStatus, ExamSummary, Profile } from "@/lib/types";

export interface InsightsResponse {
  profile: Profile;
  ai: AiStatus;
  insights: Insights;
  exams: ExamSummary[];
}
