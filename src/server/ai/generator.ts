import { buildBlueprint, type Slot } from "@/lib/blueprint";
import type { ExamConfig, Question, QuestionType, Difficulty, RubricPoint, SourcePage, SourceReference } from "@/lib/types";
import { AppError } from "../errors";
import { verifyReferences } from "../sources/verify";
import { askJson, asArray } from "./ask";
import {
  auditPrompt,
  auditProtocol,
  coveragePrompt,
  coverageProtocol,
  examinerSystem,
  generationPrompt,
  generationProtocol,
} from "./prompts";
import type { AIProvider } from "./provider";
import { auditItem, auditSchema, coverageItem, coverageSchema, generationSchema, questionItem, type QuestionItem } from "./schemas";

const BATCH_SIZE = 6;
const MAX_ROUNDS = 3;

export interface GenerationHistory {
  previousQuestions: string[];
  focusGaps: string[];
  weights: Map<string, number>;
}

export interface GenerationInput {
  config: ExamConfig;
  pages: SourcePage[];
  history: GenerationHistory;
  idPrefix: string;
}

/** Stops the examination early if the document cannot support what was asked for. */
export async function checkCoverage(provider: AIProvider, config: ExamConfig, pages: SourcePage[]): Promise<void> {
  const reply = await askJson(provider, {
    purpose: "coverage",
    system: examinerSystem(config, pages, config.questionCount, coverageProtocol()),
    prompt: coveragePrompt(config),
    schema: coverageSchema,
  });
  const found = new Map(
    asArray(reply.topics)
      .map((t) => coverageItem.safeParse(t))
      .flatMap((r) => (r.success ? [[r.data.topicId, r.data] as const] : [])),
  );
  if (found.size === 0) {
    throw new AppError("AI_INCOMPLETE", "The AI did not complete its check of your source material. Please try again.", 502);
  }
  const unsupported = config.topics
    .filter((t) => found.get(t.topicId)?.supported !== true)
    .map((t) => ({
      topicId: t.topicId,
      topic: t.topic,
      reason: found.get(t.topicId)?.reason || "No supporting content was confirmed.",
    }));
  if (unsupported.length) {
    throw new AppError(
      "SOURCE_TOPIC_MISSING",
      unsupported.length === config.topics.length
        ? "The selected pages do not cover any of your selected topics. Choose different pages, topics or another document."
        : "Your source material does not cover some of the selected topics.",
      422,
      { unsupported },
    );
  }
  const max = Math.floor(Number(reply.maxMeaningfulQuestions));
  if (Number.isFinite(max) && max < config.questionCount) {
    throw insufficient(Math.max(0, max), config.questionCount);
  }
}

function insufficient(max: number, requested: number): AppError {
  return new AppError(
    "SOURCE_INSUFFICIENT",
    max > 0
      ? `The selected material supports only about ${max} meaningful question${max === 1 ? "" : "s"}, not ${requested}. Reduce the count or add more pages.`
      : "The selected material is not sufficient to set meaningful questions on these topics.",
    422,
    { maxQuestions: max },
  );
}

const MARK_LIMITS: Record<Difficulty, [number, number]> = { easy: [2, 4], medium: [4, 6], hard: [6, 10] };

export function clampMarks(marks: number, type: QuestionType, difficulty: Difficulty): number {
  const [low, high] = type === "mcq" ? [1, 2] : MARK_LIMITS[difficulty];
  return Math.min(high, Math.max(low, Math.round(marks)));
}

/** Rescales rubric marks in half-mark steps so they add up to the question's marks. */
export function fitRubric(rubric: RubricPoint[], marks: number): RubricPoint[] {
  const units = marks * 2;
  let points = rubric.map((r) => ({ ...r }));
  if (points.length > units) {
    const extra = points.splice(units - 1);
    points.push({ point: extra.map((e) => e.point).join("; "), marks: extra.reduce((s, e) => s + e.marks, 0) });
  }
  const total = points.reduce((s, p) => s + p.marks, 0);
  const exact = points.map((p) => (p.marks / total) * units);
  const given = exact.map((e) => Math.max(1, Math.floor(e)));
  let left = units - given.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r);
  for (let k = 0; left > 0; k++, left--) given[byRemainder[k % byRemainder.length]!.i]! += 1;
  while (left < 0) {
    const largest = given.indexOf(Math.max(...given));
    given[largest]! -= 1;
    left++;
  }
  points = points.map((p, i) => ({ point: p.point, marks: given[i]! / 2 }));
  return points;
}

const tokens = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

export function tooSimilar(a: string, b: string): boolean {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  const jaccard = shared / (x.size + y.size - shared);
  // Numbers matter: two numerical problems with different data are different questions.
  const numbers = (s: Set<string>) => [...s].filter((t) => /\d/.test(t)).sort().join(",");
  return jaccard >= 0.8 && numbers(x) === numbers(y);
}

/** Deterministic checks on one draft. Returns the question, or why it was rejected. */
function buildQuestion(
  item: QuestionItem,
  slot: Slot,
  input: GenerationInput,
): { question: Question } | { rejected: string } {
  const { config } = input;
  const isMcq = item.type === "mcq";
  let options: string[] | undefined;
  if (isMcq) {
    options = item.options ?? [];
    const distinct = new Set(options.map((o) => o.toLowerCase())).size;
    if (options.length !== 4 || distinct !== 4) return { rejected: "An MCQ must have four different options." };
    if (item.correctOption == null || item.correctOption < 0 || item.correctOption > 3) {
      return { rejected: "An MCQ must identify one correct option." };
    }
  }
  if (!isMcq && config.context?.mcq === "only") return { rejected: "The student asked for multiple-choice questions only." };
  let references: SourceReference[] = item.sourceReferences;
  if (config.mode === "source") {
    // Record which document and page each verified quotation came from.
    references = verifyReferences(references, input.pages).map((r) => {
      const page = input.pages.find((p) => p.page === r.page);
      return page?.source ? { ...r, source: page.source, sourcePage: page.sourcePage } : r;
    });
    if (references.length === 0) {
      return { rejected: "The cited quotation was not found in the source material. Quote the text exactly." };
    }
  } else references = [];

  const marks = clampMarks(item.marks, item.type, slot.difficulty);
  return {
    question: {
      id: `${input.idPrefix}-q${slot.slot}`,
      number: slot.slot,
      text: item.text,
      subject: config.subject,
      unitId: slot.topic.unitId,
      unit: slot.topic.unit,
      topicId: slot.topic.topicId,
      topic: slot.topic.topic,
      difficulty: slot.difficulty,
      type: item.type,
      marks,
      ...(isMcq ? { options, correctOption: item.correctOption! } : {}),
      referenceAnswer: item.referenceAnswer,
      rubric: fitRubric(item.rubric, marks),
      sourceReferences: references,
      estimatedMinutes: Math.min(30, Math.max(1, Math.round(item.estimatedMinutes))),
    },
  };
}

/**
 * Produces exactly the requested number of checked questions, or throws.
 * Each draft passes code checks and then a second AI moderation pass.
 */
export async function generateQuestions(
  writer: AIProvider,
  moderator: AIProvider,
  input: GenerationInput,
): Promise<{ questions: Question[]; notices: string[] }> {
  const { config, pages, history } = input;
  const count = config.questionCount;
  if (config.mode === "source") await checkCoverage(writer, config, pages);

  const blueprint = buildBlueprint(config.topics, count, config.difficulty, history.weights);
  const accepted = new Map<number, Question>();
  const rejections: string[] = [];
  const preference = config.context?.mcq;
  const mcqLimit = preference === "only" ? count : preference === "none" ? 0 : Math.max(1, Math.floor(count * 0.25));
  let unfillable = 0;

  for (let round = 1; round <= MAX_ROUNDS && accepted.size < count; round++) {
    const pending = blueprint.filter((s) => !accepted.has(s.slot));
    unfillable = 0;
    for (let start = 0; start < pending.length; start += BATCH_SIZE) {
      const slots = pending.slice(start, start + BATCH_SIZE);
      const mcqUsed = [...accepted.values()].filter((q) => q.type === "mcq").length;
      const reply = await askJson(writer, {
        purpose: "generate",
        system: examinerSystem(config, pages, count, generationProtocol()),
        prompt: generationPrompt(config, {
          slots,
          totalCount: count,
          alreadyAsked: [...accepted.values()].map((q) => q.text),
          previousExamQuestions: history.previousQuestions,
          focusGaps: history.focusGaps,
          rejections: [...new Set(rejections)].slice(-6),
          mcqRemaining: Math.max(0, mcqLimit - mcqUsed),
        }),
        schema: generationSchema,
      });
      unfillable += asArray(reply.unfillable).length;

      const drafts: Question[] = [];
      for (const raw of asArray(reply.questions)) {
        const parsed = questionItem.safeParse(raw);
        if (!parsed.success) {
          rejections.push("A question was incomplete (text, reference answer and rubric are all required).");
          continue;
        }
        const slot = slots.find((s) => s.slot === parsed.data.slot);
        if (!slot || drafts.some((d) => d.number === slot.slot)) continue;
        const built = buildQuestion(parsed.data, slot, input);
        if ("rejected" in built) {
          rejections.push(built.rejected);
          continue;
        }
        const q = built.question;
        const others = [...accepted.values(), ...drafts].map((o) => o.text);
        if ([...others, ...history.previousQuestions].some((t) => tooSimilar(t, q.text))) {
          rejections.push(`A question repeated one already used: "${q.text.slice(0, 80)}"`);
          continue;
        }
        if (q.type === "mcq" && mcqUsed + drafts.filter((d) => d.type === "mcq").length >= mcqLimit) {
          rejections.push(mcqLimit ? "Too many multiple-choice questions. Use open-ended types." : "The student asked for no multiple-choice questions.");
          continue;
        }
        drafts.push(q);
      }
      if (!drafts.length) continue;

      const audit = await askJson(moderator, {
        purpose: "audit",
        system: examinerSystem(config, pages, count, auditProtocol()),
        prompt: auditPrompt(
          config,
          drafts.map((q) => ({
            slot: q.number,
            question: {
              topic: q.topic,
              type: q.type,
              text: q.text,
              options: q.options,
              correctOption: q.correctOption,
              referenceAnswer: q.referenceAnswer,
              rubric: q.rubric,
              sourceReferences: q.sourceReferences,
            },
          })),
        ),
        schema: auditSchema,
      });
      const verdicts = new Map(
        asArray(audit.results)
          .map((r) => auditItem.safeParse(r))
          .flatMap((r) => (r.success ? [[r.data.slot, r.data] as const] : [])),
      );
      for (const draft of drafts) {
        const verdict = verdicts.get(draft.number);
        // A draft the moderator did not explicitly approve is never used.
        if (verdict?.approved) accepted.set(draft.number, draft);
        else if (verdict?.issues) rejections.push(verdict.issues.slice(0, 240));
      }
    }
  }

  if (accepted.size < count) {
    if (config.mode === "source" && unfillable > 0) throw insufficient(accepted.size, count);
    throw new AppError(
      "AI_INCOMPLETE",
      `Only ${accepted.size} of ${count} questions passed the quality checks, so no examination was created. Try again, or choose fewer questions${config.mode === "source" ? " or more source pages" : ""}.`,
      502,
      { maxQuestions: accepted.size },
    );
  }

  const questions = blueprint.map((s) => accepted.get(s.slot)!);
  const notices: string[] = [];
  const covered = new Set(questions.map((q) => q.topicId)).size;
  if (covered < config.topics.length) {
    notices.push(
      `You selected ${config.topics.length} topics but ${count} question${count === 1 ? "" : "s"}, so ${covered} topic${covered === 1 ? " is" : "s are"} examined, spread across your units.`,
    );
  }
  return { questions, notices };
}
