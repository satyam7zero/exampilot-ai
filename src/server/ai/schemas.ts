/** Response shapes: JSON Schema is sent to the model, zod checks what comes back. */
import { z } from "zod";

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const num = { type: "number" } as const;
const bool = { type: "boolean" } as const;
const list = (items: unknown) => ({ type: "array", items });
const obj = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
});

const text = z.string().trim();
const filled = text.min(1);
const loose = text.catch("").default("");

// ----- Coverage -----
export const coverageSchema = obj({
  topics: list(obj({ topicId: str, supported: bool, pages: list(int), reason: str })),
  maxMeaningfulQuestions: int,
});
export const coverageItem = z.object({
  topicId: filled,
  supported: z.boolean(),
  reason: loose,
});

// ----- Question generation -----
export const generationSchema = obj({
  questions: list(
    obj(
      {
        slot: int,
        type: { type: "string", enum: ["descriptive", "short", "numerical", "mcq"] },
        text: str,
        marks: int,
        options: list(str),
        correctOption: int,
        referenceAnswer: str,
        rubric: list(obj({ point: str, marks: num })),
        sourceReferences: list(obj({ page: int, quote: str })),
        estimatedMinutes: num,
      },
      ["slot", "type", "text", "marks", "referenceAnswer", "rubric", "sourceReferences", "estimatedMinutes"],
    ),
  ),
  unfillable: list(obj({ slot: int, reason: str })),
});
export const questionItem = z.object({
  slot: z.coerce.number().int(),
  type: z.enum(["descriptive", "short", "numerical", "mcq"]),
  text: filled.min(12).max(4000),
  marks: z.coerce.number().positive(),
  options: z.array(filled).nullish(),
  correctOption: z.coerce.number().int().nullish(),
  referenceAnswer: filled,
  rubric: z.array(z.object({ point: filled, marks: z.coerce.number().positive() })).min(1),
  sourceReferences: z.array(z.object({ page: z.coerce.number().int(), quote: filled })).catch([]).default([]),
  estimatedMinutes: z.coerce.number().positive().catch(5).default(5),
});
export type QuestionItem = z.infer<typeof questionItem>;

// ----- Quality check -----
export const auditSchema = obj({
  results: list(obj({ slot: int, independentSolution: str, approved: bool, issues: str })),
});
export const auditItem = z.object({ slot: z.coerce.number().int(), approved: z.boolean(), issues: loose });

// ----- Marking -----
export const evaluationSchema = obj({
  evaluations: list(
    obj({
      questionId: str,
      rubricAwards: list(obj({ index: int, reason: str, awarded: num })),
      feedback: str,
      didWell: str,
      missing: str,
      suggestion: str,
      gaps: list(str),
    }),
  ),
});
export const evaluationItem = z.object({
  questionId: filled,
  rubricAwards: z.array(z.object({ index: z.coerce.number().int(), awarded: z.coerce.number() })).min(1),
  feedback: filled,
  didWell: loose,
  missing: loose,
  suggestion: loose,
  gaps: z.array(z.string()).catch([]).default([]),
});

// ----- Mastery report -----
const insight = obj({ concept: str, detail: str, questionNumbers: list(int) });
export const reportSchema = obj({
  summary: str,
  masterySummary: str,
  strengths: list(insight),
  weaknesses: list(insight),
  knowledgeGaps: list(insight),
  recommendations: list(obj({ topicId: str, reason: str, concept: str, practice: str })),
});
export const insightItem = z.object({
  concept: filled,
  detail: filled,
  questionNumbers: z.array(z.coerce.number().int()).catch([]).default([]),
});
export const recommendationItem = z.object({ topicId: filled, reason: filled, concept: filled, practice: filled });

// ----- Reading the student's description -----
export const interpretSchema = obj({
  institution: str,
  university: str,
  course: str,
  year: str,
  semester: str,
  subject: str,
  level: str,
  units: list(str),
  chapters: list(str),
  topics: list(obj({ name: str, unit: str })),
  instructions: str,
  mcq: { type: "string", enum: ["none", "only", "default"] },
  questionCount: int,
  difficulty: { type: "string", enum: ["easy", "medium", "hard", "mixed", "unspecified"] },
  durationMinutes: int,
  untimed: bool,
  usesAttachedMaterial: bool,
  pageRange: str,
});
const strings = z.array(z.string()).catch([]).default([]);
export const interpretItem = z.object({
  institution: loose,
  university: loose,
  course: loose,
  year: loose,
  semester: loose,
  subject: loose,
  level: loose,
  units: strings,
  chapters: strings,
  topics: z.array(z.object({ name: loose, unit: loose })).catch([]).default([]),
  instructions: loose,
  mcq: z.enum(["none", "only", "default"]).catch("default").default("default"),
  questionCount: z.coerce.number().int().catch(0).default(0),
  difficulty: z.enum(["easy", "medium", "hard", "mixed", "unspecified"]).catch("unspecified").default("unspecified"),
  durationMinutes: z.coerce.number().int().catch(0).default(0),
  untimed: z.boolean().catch(false).default(false),
  usesAttachedMaterial: z.boolean().catch(false).default(false),
  pageRange: loose,
});
export type Parsed = z.infer<typeof interpretItem>;

// ----- Topics found in the attached material -----
export const outlineSchema = obj({ examinableTopics: list(obj({ name: str, unit: str, quote: str })) });
export const outlineItem = z.object({ name: filled.max(150), unit: loose, quote: filled });
