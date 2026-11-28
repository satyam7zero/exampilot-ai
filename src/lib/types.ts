/** Shared domain types used by both the server and the browser. */

export type Difficulty = "easy" | "medium" | "hard";
export type DifficultySetting = Difficulty | "mixed";
export type QuestionType = "descriptive" | "short" | "numerical" | "mcq";
export type ExamMode = "source" | "syllabus";
export type FocusMode = "standard" | "weak" | "incorrect";

// ---------- Syllabus ----------
export interface Topic {
  id: string;
  name: string;
}
export interface Unit {
  id: string;
  name: string;
  topics: Topic[];
}
export interface Subject {
  id: string;
  name: string;
  units: Unit[];
  /** "sample" until the student edits it. Neither value means officially verified. */
  origin: "sample" | "edited";
}
export interface Syllabus {
  university: string;
  course: string;
  semester: string;
  subjects: Subject[];
}

export interface SelectedTopic {
  topicId: string;
  topic: string;
  unitId: string;
  unit: string;
}

// ---------- Sources ----------
export interface SourcePage {
  /** Unique within one examination. */
  page: number;
  text: string;
  /** Set when an examination combines several documents: which one, and the page within it. */
  source?: string;
  sourcePage?: number;
}
export interface SourceSection {
  title: string;
  startPage: number;
  endPage: number;
}
export interface SourceRecord {
  id: string;
  name: string;
  kind: "pdf" | "docx" | "text";
  createdAt: string;
  pageCount: number;
  /** True for real PDF pages; false when pages are artificial text blocks. */
  realPages: boolean;
  charCount: number;
  warnings: string[];
  sections: SourceSection[];
  pages: SourcePage[];
}
export interface SourceSummary extends Omit<SourceRecord, "pages"> {
  emptyPages: number[];
}

// ---------- Examination ----------
/** Academic context in the student's own words. Anything not stated is left out. */
export interface ExamContext {
  institution?: string;
  university?: string;
  course?: string;
  year?: string;
  semester?: string;
  subject?: string;
  level?: string;
  units?: string[];
  chapters?: string[];
  instructions?: string;
  mcq?: "none" | "only";
}

export interface AttachedSource {
  id: string;
  name?: string;
  /** e.g. "1-5, 8". Empty means the whole document. */
  pageRange: string;
}

export interface ExamConfig {
  university: string;
  course: string;
  semester: string;
  subjectId: string;
  subject: string;
  topics: SelectedTopic[];
  mode: ExamMode;
  /** The student's own description of the examination. */
  description?: string;
  context?: ExamContext;
  sources?: AttachedSource[];
  /** Used by examinations saved before several documents could be attached. */
  sourceId?: string;
  sourceName?: string;
  pageRange?: string;
  questionCount: number;
  difficulty: DifficultySetting;
  durationMinutes: number | null;
  focus: FocusMode;
}

export interface SourceReference {
  page: number;
  quote: string;
  source?: string;
  sourcePage?: number;
}
export interface RubricPoint {
  point: string;
  marks: number;
}

export interface Question {
  id: string;
  number: number;
  text: string;
  subject: string;
  unitId: string;
  unit: string;
  topicId: string;
  topic: string;
  difficulty: Difficulty;
  type: QuestionType;
  marks: number;
  options?: string[];
  correctOption?: number;
  referenceAnswer: string;
  rubric: RubricPoint[];
  sourceReferences: SourceReference[];
  estimatedMinutes: number;
}

/** What the browser is allowed to see while an examination is open. */
export type PublicQuestion = Pick<
  Question,
  "id" | "number" | "text" | "unit" | "topic" | "difficulty" | "type" | "marks" | "options"
>;

export interface Answer {
  text: string;
  selectedOption: number | null;
  updatedAt: string;
}

export type Verdict = "correct" | "partial" | "incorrect" | "unanswered";

export interface QuestionEvaluation {
  questionId: string;
  marksAwarded: number;
  verdict: Verdict;
  feedback: string;
  didWell: string;
  missing: string;
  suggestion: string;
  /** Short names of concepts the answer showed to be missing or wrong. */
  gaps: string[];
  rubricAwards: { point: string; marks: number; awarded: number }[];
}

export type PerformanceLevel = "strong" | "developing" | "weak";

export interface Insight {
  concept: string;
  detail: string;
  questionNumbers: number[];
}
export interface Recommendation {
  topicId: string;
  topic: string;
  unitId: string;
  unit: string;
  reason: string;
  concept: string;
  practice: string;
  percentage: number;
  level: PerformanceLevel;
}
export interface Report {
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  answered: number;
  total: number;
  summary: string;
  masterySummary: string;
  strengths: Insight[];
  weaknesses: Insight[];
  knowledgeGaps: Insight[];
  recommendations: Recommendation[];
  mastery: { demonstrated: string[]; partial: string[]; needsRevision: string[] };
  evaluations: QuestionEvaluation[];
  evaluatedAt: string;
  evaluator: string;
  /** True when the written analysis could not be generated and was built from the marks. */
  summaryFallback: boolean;
}

export type ExamStatus = "ready" | "in_progress" | "submitted" | "completed";

export interface ExamRecord {
  id: string;
  createdAt: string;
  status: ExamStatus;
  demo: boolean;
  generator: string;
  config: ExamConfig;
  /** Messages the student should know about this paper. */
  notices: string[];
  questions: Question[];
  /** Copy of the source pages used, so marking still works if the upload is deleted. */
  sourcePages: SourcePage[];
  answers: Record<string, Answer>;
  startedAt?: string;
  submittedAt?: string;
  autoSubmitted?: boolean;
  completedAt?: string;
  /** Marks already produced; kept so that a failed marking run can resume. */
  partialEvaluations?: QuestionEvaluation[];
  evaluationError?: string;
  report?: Report;
}

export interface ExamSummary {
  id: string;
  createdAt: string;
  completedAt?: string;
  status: ExamStatus;
  demo: boolean;
  subject: string;
  subjectId: string;
  /** University, course, year and similar details, if the student gave them. */
  details?: string;
  units: string[];
  topics: string[];
  mode: ExamMode;
  sourceName?: string;
  questionCount: number;
  difficulty: DifficultySetting;
  durationMinutes: number | null;
  timeTakenMinutes: number | null;
  marksObtained?: number;
  maxMarks: number;
  percentage?: number;
}

/** Response for GET /api/exams/:id */
export type ExamView =
  | {
      state: "open";
      exam: ExamSummary & {
        notices: string[];
        mode: ExamMode;
        estimatedMinutes: number;
        status: "ready" | "in_progress";
      };
      questions: PublicQuestion[];
      answers: Record<string, Answer>;
      remainingMs: number | null;
    }
  | {
      state: "submitted";
      exam: ExamSummary;
      answered: number;
      evaluationError?: string;
    }
  | {
      state: "completed";
      exam: ExamSummary & { notices: string[] };
      questions: Question[];
      answers: Record<string, Answer>;
      report: Report;
    };

export interface Profile {
  name: string;
  university: string;
  course: string;
  semester: string;
  college: string;
  defaultQuestionCount: number;
  defaultDifficulty: DifficultySetting;
  defaultDuration: number | null;
}

export interface AiStatus {
  mode: "live" | "demo";
  provider: string;
  model: string;
  evalModel: string;
  reason: string;
}

// ---------- Examination setup ----------
export interface RevisionRequest {
  subjectId: string;
  focus: "weak" | "incorrect" | "all";
  unitId?: string;
  topicId?: string;
}

/** What the setup screen sends. A setting that is left out is taken from the description. */
export interface SetupRequest {
  description: string;
  sources: { id: string; pageRange: string }[];
  mode?: ExamMode;
  questionCount?: number;
  difficulty?: DifficultySetting;
  /** null means untimed. */
  durationMinutes?: number | null;
  revision?: RevisionRequest;
}

/** What the student confirms before the examination is generated. */
export interface Interpretation {
  config: ExamConfig;
  rows: { label: string; value: string }[];
  warnings: string[];
  /** Reasons the examination cannot be generated yet. */
  problems: string[];
  reader: "ai" | "basic" | "history";
}
