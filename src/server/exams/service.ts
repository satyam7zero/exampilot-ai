import { randomUUID } from "node:crypto";
import { buildInsights, completedExams, unique } from "@/lib/analytics";
import { detailsLine } from "@/lib/context";
import type { Answer, ExamConfig, ExamRecord, ExamSummary, ExamView, PublicQuestion, Question } from "@/lib/types";
import { aiSetup } from "../ai";
import { demoExam, demoReport } from "../ai/demo";
import { isAnswered, markAnswers, writeReport } from "../ai/evaluator";
import { generateQuestions, type GenerationHistory } from "../ai/generator";
import { AppError } from "../errors";
import { selectFromSources } from "../sources/select";
import { repository } from "../storage";
import { attachmentsOf, loadSources } from "./sources";

/** Allowance for network delay when the timer runs out. */
export const GRACE_MS = 15_000;

const notFound = () => new AppError("NOT_FOUND", "This examination does not exist. It may have been deleted.", 404);

export function deadlineOf(exam: ExamRecord): number | null {
  if (!exam.startedAt || !exam.config.durationMinutes) return null;
  return Date.parse(exam.startedAt) + exam.config.durationMinutes * 60_000;
}

export function summarize(exam: ExamRecord): ExamSummary {
  const end = exam.submittedAt;
  return {
    id: exam.id,
    createdAt: exam.createdAt,
    completedAt: exam.completedAt,
    status: exam.status,
    demo: exam.demo,
    subject: exam.config.subject,
    subjectId: exam.config.subjectId,
    details: detailsLine(exam.config) || undefined,
    units: unique(exam.config.topics.map((t) => t.unit)),
    topics: unique(exam.config.topics.map((t) => t.topic)),
    mode: exam.config.mode,
    sourceName: exam.config.sourceName,
    questionCount: exam.questions.length,
    difficulty: exam.config.difficulty,
    durationMinutes: exam.config.durationMinutes,
    timeTakenMinutes:
      exam.startedAt && end ? Math.max(1, Math.round((Date.parse(end) - Date.parse(exam.startedAt)) / 60_000)) : null,
    marksObtained: exam.report?.marksObtained,
    maxMarks: exam.questions.reduce((s, q) => s + q.marks, 0),
    percentage: exam.report?.percentage,
  };
}

/** Removes everything that would help the student during the examination. */
export function publicQuestion(q: Question): PublicQuestion {
  return {
    id: q.id,
    number: q.number,
    text: q.text,
    unit: q.unit,
    topic: q.topic,
    difficulty: q.difficulty,
    type: q.type,
    marks: q.marks,
    options: q.options,
  };
}

/** What earlier results say about this subject, used to set a better next paper. */
export function historyFor(config: ExamConfig, exams: ExamRecord[]): GenerationHistory {
  const own = exams.filter((e) => e.config.subjectId === config.subjectId);
  const genuine = own.filter((e) => !e.demo);
  const topicIds = new Set(config.topics.map((t) => t.topicId));
  const insights = buildInsights(genuine, { includeDemo: false });
  const weights = new Map(
    insights.topics.filter((t) => topicIds.has(t.topicId)).map((t) => [t.topicId, t.mastery < 50 ? 3 : t.mastery < 75 ? 2 : 0.75]),
  );
  const newestFirst = [...genuine].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const previousQuestions = newestFirst
    .flatMap((e) => e.questions)
    .filter((q) => topicIds.has(q.topicId))
    .slice(0, 60)
    .map((q) => q.text);

  let focusGaps: string[] = [];
  if (config.focus === "weak") {
    focusGaps = insights.topics.filter((t) => topicIds.has(t.topicId)).flatMap((t) => t.gaps.map((g) => `${t.label}: ${g}`));
  } else if (config.focus === "incorrect") {
    focusGaps = completedExams(genuine)
      .reverse()
      .flatMap((exam) =>
        exam.report.evaluations
          .filter((ev) => ev.verdict !== "correct")
          .flatMap((ev) => {
            const q = exam.questions.find((x) => x.id === ev.questionId);
            if (!q || !topicIds.has(q.topicId)) return [];
            return ev.gaps.length ? ev.gaps.map((g) => `${q.topic}: ${g}`) : [`${q.topic}: concept tested by "${q.text.slice(0, 150)}"`];
          }),
      );
  }
  return { previousQuestions, focusGaps: unique(focusGaps).slice(0, 25), weights };
}

export async function createExam(config: ExamConfig): Promise<ExamRecord> {
  const repo = repository();
  const ai = aiSetup();
  const id = `ex_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
  let sourcePages: ExamRecord["sourcePages"] = [];
  const notices: string[] = [];
  let finalConfig: ExamConfig = { ...config, sourceName: undefined };

  if (config.mode === "source") {
    const attached = attachmentsOf(config);
    if (!attached.length) {
      throw new AppError("SOURCE_REQUIRED", "Attach study material for a source-restricted examination.");
    }
    const chosen = await loadSources(attached);
    const sources = chosen.map((c) => ({ id: c.source.id, name: c.source.name, pageRange: c.pageRange }));
    finalConfig = { ...finalConfig, sources, sourceName: sources.map((s) => s.name).join(", "), sourceId: undefined, pageRange: undefined };
    if (ai.writer) {
      const selected = selectFromSources(chosen, config.topics);
      sourcePages = selected.pages;
      notices.push(...selected.notices);
    }
  } else {
    finalConfig = { ...finalConfig, sources: undefined, sourceId: undefined, pageRange: undefined };
  }

  let questions: Question[];
  if (ai.writer && ai.marker) {
    const history = historyFor(finalConfig, await repo.exams.list());
    const result = await generateQuestions(ai.writer, ai.marker, { config: finalConfig, pages: sourcePages, history, idPrefix: id });
    questions = result.questions;
    notices.push(...result.notices);
    if (finalConfig.mode === "syllabus") {
      notices.push("General knowledge examination: questions use the AI's own subject knowledge, not a document you supplied.");
    }
  } else {
    const result = demoExam(finalConfig, id);
    ({ questions, config: finalConfig } = result);
    notices.push(...result.notices);
  }

  const exam: ExamRecord = {
    id,
    createdAt: new Date().toISOString(),
    status: "ready",
    demo: !ai.writer,
    generator: ai.writer ? `${ai.status.provider} · ${ai.status.model}` : "Demo sample questions",
    config: finalConfig,
    notices,
    questions,
    sourcePages,
    answers: {},
  };
  await repo.exams.put(exam);
  return exam;
}

/** Closes an examination whose time has run out, even if the browser was closed. */
async function expireIfDue(exam: ExamRecord): Promise<ExamRecord> {
  const deadline = deadlineOf(exam);
  if (exam.status !== "in_progress" || !deadline || Date.now() <= deadline + GRACE_MS) return exam;
  const updated = await repository().exams.update(exam.id, (current) =>
    current.status === "in_progress"
      ? { ...current, status: "submitted", submittedAt: new Date(deadline).toISOString(), autoSubmitted: true }
      : current,
  );
  return updated ?? exam;
}

export async function loadExam(id: string): Promise<ExamRecord> {
  const exam = await repository().exams.get(id);
  if (!exam) throw notFound();
  return expireIfDue(exam);
}

export async function listExams(): Promise<ExamRecord[]> {
  return Promise.all((await repository().exams.list()).map(expireIfDue));
}

export function viewOf(exam: ExamRecord): ExamView {
  const summary = summarize(exam);
  if (exam.status === "completed" && exam.report) {
    return { state: "completed", exam: { ...summary, notices: exam.notices }, questions: exam.questions, answers: exam.answers, report: exam.report };
  }
  if (exam.status === "ready" || exam.status === "in_progress") {
    const deadline = deadlineOf(exam);
    return {
      state: "open",
      exam: {
        ...summary,
        status: exam.status,
        notices: exam.notices,
        estimatedMinutes: exam.questions.reduce((s, q) => s + q.estimatedMinutes, 0),
      },
      questions: exam.questions.map(publicQuestion),
      answers: exam.answers,
      remainingMs: deadline ? Math.max(0, deadline - Date.now()) : null,
    };
  }
  return {
    state: "submitted",
    exam: summary,
    answered: exam.questions.filter((q) => isAnswered(q, exam.answers[q.id])).length,
    evaluationError: exam.evaluationError,
  };
}

export async function startExam(id: string): Promise<ExamRecord> {
  await loadExam(id);
  const exam = await repository().exams.update(id, (current) =>
    current.status === "ready" ? { ...current, status: "in_progress", startedAt: new Date().toISOString() } : current,
  );
  if (!exam) throw notFound();
  return exam;
}

/** Newer edits win, so a delayed request can never overwrite a later answer. */
function mergeAnswers(exam: ExamRecord, incoming: Record<string, Answer>): Record<string, Answer> {
  const merged = { ...exam.answers };
  for (const q of exam.questions) {
    const next = incoming[q.id];
    if (!next) continue;
    const current = merged[q.id];
    if (current && current.updatedAt > next.updatedAt) continue;
    merged[q.id] = {
      text: q.type === "mcq" ? "" : next.text,
      selectedOption: q.type === "mcq" ? next.selectedOption : null,
      updatedAt: next.updatedAt,
    };
  }
  return merged;
}

const withinTime = (exam: ExamRecord) => {
  const deadline = deadlineOf(exam);
  return !deadline || Date.now() <= deadline + GRACE_MS;
};

export async function saveAnswers(id: string, answers: Record<string, Answer>): Promise<void> {
  await loadExam(id);
  await repository().exams.update(id, (exam) => {
    if (exam.status !== "in_progress" || !withinTime(exam)) {
      throw new AppError("EXAM_CLOSED", "This examination is no longer accepting answers.", 409);
    }
    return { ...exam, answers: mergeAnswers(exam, answers) };
  });
}

const running = new Map<string, Promise<ExamRecord>>();

async function evaluate(id: string): Promise<ExamRecord> {
  const repo = repository();
  const exam = await repo.exams.get(id);
  if (!exam) throw notFound();
  if (exam.status === "completed") return exam;
  try {
    let report;
    if (exam.demo) report = demoReport(exam);
    else {
      const ai = aiSetup();
      const unanswered = exam.questions.every((q) => !isAnswered(q, exam.answers[q.id]));
      if ((!ai.writer || !ai.marker) && !unanswered) {
        throw new AppError(
          "AI_NOT_CONFIGURED",
          "This examination needs genuine AI marking, but no API key is configured. Your answers are saved; add the key and retry.",
          503,
        );
      }
      // With nothing answered, marking and the report need no AI call at all.
      const evaluations = await markAnswers(ai.marker!, exam, async (done) => {
        await repo.exams.update(id, (current) => ({ ...current, partialEvaluations: done }));
      });
      const label = unanswered ? "No answers to assess" : `${ai.status.provider} · ${ai.status.evalModel}`;
      report = await writeReport(ai.writer!, exam, evaluations, label);
    }
    const saved = await repo.exams.update(id, (current) => ({
      ...current,
      status: "completed",
      completedAt: new Date().toISOString(),
      report,
      partialEvaluations: undefined,
      evaluationError: undefined,
    }));
    if (!saved) throw notFound();
    return saved;
  } catch (error) {
    const message = error instanceof AppError ? error.message : "Evaluation failed unexpectedly. Your answers are saved.";
    await repo.exams.update(id, (current) => ({ ...current, evaluationError: message }));
    throw error;
  }
}

/** Locks the answers, then marks them. Calling it again retries a failed marking. */
export async function submitExam(id: string, answers: Record<string, Answer>): Promise<ExamRecord> {
  await loadExam(id);
  await repository().exams.update(id, (exam) => {
    if (exam.status === "ready") throw new AppError("NOT_STARTED", "Start the examination before submitting it.", 409);
    if (exam.status !== "in_progress") return exam;
    const inTime = withinTime(exam);
    const deadline = deadlineOf(exam);
    const now = Date.now();
    return {
      ...exam,
      answers: inTime ? mergeAnswers(exam, answers) : exam.answers,
      status: "submitted",
      submittedAt: new Date(deadline ? Math.min(now, deadline) : now).toISOString(),
      autoSubmitted: !!deadline && now >= deadline,
    };
  });
  // Two clicks, or a timer and a click, must share one marking run.
  let job = running.get(id);
  if (!job) {
    job = evaluate(id).finally(() => running.delete(id));
    running.set(id, job);
  }
  return job;
}
