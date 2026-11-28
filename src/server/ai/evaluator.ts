import { percent, round1, unique } from "@/lib/analytics";
import { levelFor } from "@/lib/constants";
import type {
  Answer,
  ExamRecord,
  Insight,
  Question,
  QuestionEvaluation,
  Recommendation,
  Report,
  Verdict,
} from "@/lib/types";
import { AppError } from "../errors";
import { askJson, asArray } from "./ask";
import { evaluationPrompt, evaluationProtocol, examinerSystem, reportPrompt, reportProtocol } from "./prompts";
import type { AIProvider } from "./provider";
import { evaluationItem, evaluationSchema, insightItem, recommendationItem, reportSchema } from "./schemas";

const BATCH_SIZE = 5;
const halfStep = (n: number) => Math.round(n * 2) / 2;

export function isAnswered(question: Question, answer: Answer | undefined): boolean {
  if (!answer) return false;
  return question.type === "mcq" ? answer.selectedOption !== null : answer.text.trim().length > 0;
}

export function verdictFor(awarded: number, max: number): Verdict {
  if (awarded <= 0) return "incorrect";
  return awarded / max >= 0.85 ? "correct" : "partial";
}

/** Marks that need no judgement: blank answers and multiple choice. */
export function markObjectively(q: Question, answer: Answer | undefined): QuestionEvaluation | null {
  const zero = q.rubric.map((r) => ({ point: r.point, marks: r.marks, awarded: 0 }));
  if (!isAnswered(q, answer)) {
    return {
      questionId: q.id,
      marksAwarded: 0,
      verdict: "unanswered",
      feedback: "No answer was submitted, so no marks were awarded.",
      didWell: "Nothing to assess.",
      missing: "The whole answer.",
      suggestion: `Study the model answer, then practise explaining "${q.topic}" in your own words.`,
      gaps: [],
      rubricAwards: zero,
    };
  }
  if (q.type !== "mcq") return null;
  const correct = answer!.selectedOption === q.correctOption;
  const right = q.options?.[q.correctOption ?? -1] ?? "";
  return {
    questionId: q.id,
    marksAwarded: correct ? q.marks : 0,
    verdict: correct ? "correct" : "incorrect",
    feedback: correct ? "You selected the correct option." : `The correct option is "${right}".`,
    didWell: correct ? "Identified the correct option." : "Nothing credited for this selection.",
    missing: correct ? "" : "The correct choice.",
    suggestion: correct ? "" : `Review why "${right}" is correct and why your choice is not.`,
    gaps: correct ? [] : [q.topic],
    rubricAwards: q.rubric.map((r) => ({ point: r.point, marks: r.marks, awarded: correct ? r.marks : 0 })),
  };
}

export async function markAnswers(
  marker: AIProvider,
  exam: ExamRecord,
  onProgress: (done: QuestionEvaluation[]) => Promise<void>,
): Promise<QuestionEvaluation[]> {
  const done = new Map((exam.partialEvaluations ?? []).map((e) => [e.questionId, e]));
  for (const q of exam.questions) {
    if (done.has(q.id)) continue;
    const objective = markObjectively(q, exam.answers[q.id]);
    if (objective) done.set(q.id, objective);
  }

  for (let round = 1; round <= 3; round++) {
    const pending = exam.questions.filter((q) => !done.has(q.id));
    if (!pending.length) break;
    for (let start = 0; start < pending.length; start += BATCH_SIZE) {
      const batch = pending.slice(start, start + BATCH_SIZE);
      // Send only the source pages that these questions cite, to keep requests small.
      const cited = new Set(batch.flatMap((q) => q.sourceReferences.map((r) => r.page)));
      const reply = await askJson(marker, {
        purpose: "evaluate",
        system: examinerSystem(exam.config, exam.sourcePages.filter((p) => cited.has(p.page)), exam.questions.length, evaluationProtocol()),
        prompt: evaluationPrompt(exam.config, batch.map((question) => ({ question, answer: exam.answers[question.id]!.text }))),
        schema: evaluationSchema,
      });
      for (const raw of asArray(reply.evaluations)) {
        const parsed = evaluationItem.safeParse(raw);
        if (!parsed.success) continue;
        const item = parsed.data;
        const q = batch.find((b) => b.id === item.questionId);
        if (!q) continue;
        // Every rubric point must be marked, and marks are totalled here, not by the model.
        const awards = new Map(item.rubricAwards.map((a) => [a.index, a.awarded]));
        if (!q.rubric.every((_, i) => Number.isFinite(awards.get(i)))) continue;
        const rubricAwards = q.rubric.map((r, i) => ({
          point: r.point,
          marks: r.marks,
          awarded: Math.min(r.marks, Math.max(0, halfStep(awards.get(i)!))),
        }));
        const marksAwarded = Math.min(q.marks, rubricAwards.reduce((s, a) => s + a.awarded, 0));
        done.set(q.id, {
          questionId: q.id,
          marksAwarded,
          verdict: verdictFor(marksAwarded, q.marks),
          feedback: item.feedback,
          didWell: item.didWell,
          missing: item.missing,
          suggestion: item.suggestion,
          gaps: marksAwarded >= q.marks ? [] : unique(item.gaps.map((g) => g.trim().slice(0, 100))).slice(0, 5),
          rubricAwards,
        });
      }
      await onProgress([...done.values()]);
    }
  }

  const missing = exam.questions.filter((q) => !done.has(q.id));
  if (missing.length) {
    throw new AppError(
      "AI_INCOMPLETE",
      `The AI did not finish marking ${missing.length} answer${missing.length === 1 ? "" : "s"}. Your answers are saved; retry the evaluation.`,
      502,
    );
  }
  return exam.questions.map((q) => done.get(q.id)!);
}

interface TopicResult {
  topicId: string;
  topic: string;
  unitId: string;
  unit: string;
  percentage: number;
  questions: number[];
  gaps: string[];
}

function topicResults(questions: Question[], evaluations: QuestionEvaluation[]): TopicResult[] {
  const map = new Map<string, TopicResult & { marks: number; max: number }>();
  questions.forEach((q, i) => {
    const ev = evaluations[i]!;
    const t = map.get(q.topicId) ?? { topicId: q.topicId, topic: q.topic, unitId: q.unitId, unit: q.unit, percentage: 0, questions: [], gaps: [], marks: 0, max: 0 };
    t.marks += ev.marksAwarded;
    t.max += q.marks;
    t.questions.push(q.number);
    t.gaps = unique([...t.gaps, ...ev.gaps]);
    t.percentage = percent(t.marks, t.max);
    map.set(q.topicId, t);
  });
  return [...map.values()].sort((a, b) => a.percentage - b.percentage);
}

/** Marks, mastery levels and the list of topics to revise are always computed from marks. */
export function assembleReport(
  exam: ExamRecord,
  evaluations: QuestionEvaluation[],
  analysis: Record<string, unknown> | null,
  evaluator: string,
): Report {
  const questions = exam.questions;
  const marksObtained = round1(evaluations.reduce((s, e) => s + e.marksAwarded, 0));
  const maxMarks = questions.reduce((s, q) => s + q.marks, 0);
  const percentage = percent(marksObtained, maxMarks);
  const answered = evaluations.filter((e) => e.verdict !== "unanswered").length;
  const topics = topicResults(questions, evaluations);
  const ratio = new Map(questions.map((q, i) => [q.number, evaluations[i]!.marksAwarded / q.marks]));

  const insights = (value: unknown, allowed: (r: number) => boolean): Insight[] =>
    asArray(value).flatMap((raw) => {
      const parsed = insightItem.safeParse(raw);
      if (!parsed.success) return [];
      // A claim must point at questions whose marks actually bear it out.
      const cited = [...new Set(parsed.data.questionNumbers)].filter((n) => ratio.has(n) && allowed(ratio.get(n)!));
      return cited.length ? [{ ...parsed.data, questionNumbers: cited }] : [];
    });

  const suggested = new Map(
    asArray(analysis?.recommendations)
      .map((r) => recommendationItem.safeParse(r))
      .flatMap((r) => (r.success ? [[r.data.topicId, r.data] as const] : [])),
  );
  const recommendations: Recommendation[] = topics
    .filter((t) => t.percentage < 75)
    .map((t) => {
      const ai = suggested.get(t.topicId);
      const worst = questions.findIndex((q) => q.number === t.questions.slice().sort((a, b) => ratio.get(a)! - ratio.get(b)!)[0]);
      return {
        topicId: t.topicId,
        topic: t.topic,
        unitId: t.unitId,
        unit: t.unit,
        percentage: t.percentage,
        level: levelFor(t.percentage),
        reason: ai?.reason ?? `You scored ${t.percentage}% on question${t.questions.length === 1 ? "" : "s"} ${t.questions.join(", ")}.`,
        concept: ai?.concept ?? (t.gaps.slice(0, 3).join("; ") || t.topic),
        practice: ai?.practice ?? (evaluations[worst]?.suggestion || `Redo question ${questions[worst]?.number} without notes and compare with the model answer.`),
      };
    });

  const fromMarks = {
    strengths: questions.flatMap((q, i) =>
      ratio.get(q.number)! >= 0.75 ? [{ concept: q.topic, detail: evaluations[i]!.didWell || "Answered well.", questionNumbers: [q.number] }] : [],
    ),
    weaknesses: questions.flatMap((q, i) =>
      ratio.get(q.number)! < 0.75 ? [{ concept: q.topic, detail: evaluations[i]!.missing || evaluations[i]!.feedback, questionNumbers: [q.number] }] : [],
    ),
    knowledgeGaps: questions.flatMap((q, i) =>
      evaluations[i]!.gaps.map((gap) => ({ concept: gap, detail: `Missing or incorrect in question ${q.number} (${q.topic}).`, questionNumbers: [q.number] })),
    ),
  };

  const names = (low: number, high: number) => topics.filter((t) => t.percentage >= low && t.percentage < high).map((t) => t.topic);
  const mastery = { demonstrated: names(75, 101), partial: names(50, 75), needsRevision: names(0, 50) };
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const summary = text(analysis?.summary);
  const masterySummary = text(analysis?.masterySummary);

  return {
    marksObtained,
    maxMarks,
    percentage,
    answered,
    total: questions.length,
    summary:
      summary ||
      (answered === 0
        ? "No questions were answered, so no understanding could be assessed."
        : `You scored ${marksObtained} of ${maxMarks} marks (${percentage}%), answering ${answered} of ${questions.length} questions.`),
    masterySummary:
      masterySummary ||
      `Demonstrated: ${mastery.demonstrated.length} topic(s). Partially understood: ${mastery.partial.length}. Needs revision: ${mastery.needsRevision.length}.`,
    strengths: analysis ? insights(analysis.strengths, (r) => r >= 0.75) : fromMarks.strengths,
    weaknesses: analysis ? insights(analysis.weaknesses, (r) => r < 1) : fromMarks.weaknesses,
    knowledgeGaps: analysis ? insights(analysis.knowledgeGaps, (r) => r < 1) : fromMarks.knowledgeGaps,
    recommendations,
    mastery,
    evaluations,
    evaluatedAt: new Date().toISOString(),
    evaluator,
    summaryFallback: !summary,
  };
}

export async function writeReport(writer: AIProvider, exam: ExamRecord, evaluations: QuestionEvaluation[], evaluator: string): Promise<Report> {
  let analysis: Record<string, unknown> | null = null;
  if (evaluations.some((e) => e.verdict !== "unanswered")) {
    const record = {
      topics: topicResults(exam.questions, evaluations),
      questions: exam.questions.map((q, i) => {
        const e = evaluations[i]!;
        return { number: q.number, topicId: q.topicId, topic: q.topic, question: q.text, marks: q.marks, awarded: e.marksAwarded, verdict: e.verdict, feedback: e.feedback, didWell: e.didWell, missing: e.missing, gaps: e.gaps };
      }),
    };
    try {
      analysis = await askJson(writer, {
        purpose: "report",
        // The source text is not needed again: the report is written from the marks.
        system: examinerSystem(exam.config, [], exam.questions.length, reportProtocol()),
        prompt: reportPrompt(record),
        schema: reportSchema,
      });
    } catch (error) {
      // Marks are already genuine; fall back to a report built from them and say so.
      console.error("Report analysis failed", error);
    }
  }
  return assembleReport(exam, evaluations, analysis, evaluator);
}
