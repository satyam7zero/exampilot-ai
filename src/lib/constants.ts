import type { Difficulty, DifficultySetting, PerformanceLevel, Profile, QuestionType, Verdict } from "./types";

export const MIN_QUESTIONS = 1;
export const MAX_QUESTIONS = 60;
export const MAX_DURATION_MINUTES = 360;
export const MAX_ANSWER_CHARS = 12000;
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
export const QUESTION_PRESETS = [5, 10, 15, 20, 25, 30];

export const STRONG_THRESHOLD = 75;
export const WEAK_THRESHOLD = 50;

export function levelFor(percentage: number): PerformanceLevel {
  if (percentage >= STRONG_THRESHOLD) return "strong";
  if (percentage >= WEAK_THRESHOLD) return "developing";
  return "weak";
}

export const LEVEL_LABEL: Record<PerformanceLevel, string> = {
  strong: "Strong",
  developing: "Partially understood",
  weak: "Needs revision",
};

export const DIFFICULTY_LABEL: Record<DifficultySetting | Difficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  mixed: "Mixed",
};

export const TYPE_LABEL: Record<QuestionType, string> = {
  descriptive: "Descriptive",
  short: "Short answer",
  numerical: "Numerical",
  mcq: "Multiple choice",
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  correct: "Correct",
  partial: "Partially correct",
  incorrect: "Incorrect",
  unanswered: "Not answered",
};

export const DEFAULT_PROFILE: Profile = {
  name: "",
  university: "",
  course: "",
  semester: "",
  college: "",
  defaultQuestionCount: 10,
  defaultDifficulty: "mixed",
  defaultDuration: null,
};

export const MAX_ATTACHMENTS = 8;
export const MAX_DESCRIPTION_CHARS = 4000;
