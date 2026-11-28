import { z } from "zod";
import {
  MAX_ANSWER_CHARS,
  MAX_ATTACHMENTS,
  MAX_DESCRIPTION_CHARS,
  MAX_DURATION_MINUTES,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
} from "@/lib/constants";

const short = z.string().trim().min(1).max(200);
/** Optional detail: students need not state a university, course or semester. */
const optionalText = z.string().trim().max(200).default("");
const contextText = z.string().trim().max(200).optional();
const attachments = z
  .array(z.object({ id: z.string().max(80), pageRange: z.string().max(500).default("") }))
  .max(MAX_ATTACHMENTS, `Attach at most ${MAX_ATTACHMENTS} documents.`)
  .refine((list) => new Set(list.map((s) => s.id)).size === list.length, "A document is attached twice.");

export const configSchema = z.object({
  university: optionalText,
  course: optionalText,
  semester: optionalText,
  subjectId: short,
  subject: short,
  topics: z
    .array(z.object({ topicId: short, topic: short, unitId: short, unit: short }))
    .min(1, "Select at least one topic.")
    .max(150, "Select at most 150 topics."),
  mode: z.enum(["source", "syllabus"]),
  description: z.string().max(MAX_DESCRIPTION_CHARS).optional(),
  context: z
    .object({
      institution: contextText,
      university: contextText,
      course: contextText,
      year: contextText,
      semester: contextText,
      subject: contextText,
      level: contextText,
      units: z.array(z.string().max(200)).max(30).optional(),
      chapters: z.array(z.string().max(200)).max(30).optional(),
      instructions: z.string().max(1000).optional(),
      mcq: z.enum(["none", "only"]).optional(),
    })
    .optional(),
  sources: attachments.optional(),
  sourceId: z.string().max(80).optional(),
  pageRange: z.string().max(500).optional(),
  questionCount: z
    .number()
    .int("The number of questions must be a whole number.")
    .min(MIN_QUESTIONS, `Choose at least ${MIN_QUESTIONS} question.`)
    .max(MAX_QUESTIONS, `Choose at most ${MAX_QUESTIONS} questions.`),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]),
  durationMinutes: z.number().int().min(1).max(MAX_DURATION_MINUTES).nullable(),
  focus: z.enum(["standard", "weak", "incorrect"]).default("standard"),
});

export const answersSchema = z.object({
  answers: z
    .record(
      z.string().max(100),
      z.object({
        text: z.string().max(MAX_ANSWER_CHARS, `An answer can be at most ${MAX_ANSWER_CHARS} characters.`),
        selectedOption: z.number().int().min(0).max(3).nullable(),
        updatedAt: z.string().max(40),
      }),
    )
    .default({}),
});

export const profileSchema = z.object({
  name: z.string().trim().max(80),
  university: z.string().trim().max(80),
  course: z.string().trim().max(80),
  semester: z.string().trim().max(80),
  college: z.string().trim().max(120),
  defaultQuestionCount: z.number().int().min(MIN_QUESTIONS).max(MAX_QUESTIONS),
  defaultDifficulty: z.enum(["easy", "medium", "hard", "mixed"]),
  defaultDuration: z.number().int().min(1).max(MAX_DURATION_MINUTES).nullable(),
});

export const setupSchema = z.object({
  description: z.string().trim().max(MAX_DESCRIPTION_CHARS, `Keep the description under ${MAX_DESCRIPTION_CHARS} characters.`),
  sources: attachments,
  mode: z.enum(["source", "syllabus"]).optional(),
  questionCount: configSchema.shape.questionCount.optional(),
  difficulty: configSchema.shape.difficulty.optional(),
  durationMinutes: configSchema.shape.durationMinutes.optional(),
  revision: z
    .object({
      subjectId: short,
      focus: z.enum(["weak", "incorrect", "all"]),
      unitId: z.string().max(200).optional(),
      topicId: z.string().max(200).optional(),
    })
    .optional(),
});
