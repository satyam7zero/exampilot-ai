/** Understands the student's free-text description. */
import { normalizeName, type TopicName } from "@/lib/context";
import type { SourcePage } from "@/lib/types";
import { AppError } from "../errors";
import { verifyReferences } from "../sources/verify";
import { askJson, asArray } from "./ask";
import { demoSubjectFor, demoSubjectName } from "./demo";
import { INTERPRET_SYSTEM, interpretPrompt, outlinePrompt } from "./prompts";
import type { AIProvider } from "./provider";
import { interpretItem, interpretSchema, outlineItem, outlineSchema, type Parsed } from "./schemas";

// ---------- Guard against invented details ----------
const ORDINALS: Record<string, string> = {
  first: "1", second: "2", third: "3", fourth: "4", fifth: "5", sixth: "6", seventh: "7", eighth: "8",
};
/** Words that carry no identifying information on their own. */
const GENERIC = new Set(["year", "yr", "semester", "sem", "university", "college", "school", "of", "the", "and", "unit", "chapter", "module", "level", "course", "degree", "in", "a", "an"]);

const words = (text: string) =>
  normalizeName(text.replace(/(\d+)\s*(st|nd|rd|th)\b/gi, "$1"))
    .split(" ")
    .filter(Boolean)
    .map((w) => ORDINALS[w] ?? (w.length > 3 ? w.replace(/s$/, "") : w));

/** True when the words differ by at most one typing slip. */
function nearly(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y);
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2);
  return swapped || rest(1, 1) || rest(1, 0) || rest(0, 1);
}

/** Whether a value the model extracted is really present in what the student wrote. */
export function isStated(value: string, description: string): boolean {
  const wanted = words(value);
  if (!wanted.length) return false;
  const squashed = wanted.join("");
  if (squashed.length >= 5 && words(description).join("").includes(squashed)) return true;
  const present = words(description);
  const significant = wanted.filter((w) => !GENERIC.has(w));
  return (significant.length ? significant : wanted).every((w) => present.some((p) => nearly(w, p)));
}

/** Removes anything the model added that the student did not write. */
export function keepStated(parsed: Parsed, description: string): Parsed {
  const keep = (value: string) => (value && isStated(value, description) ? value.slice(0, 200) : "");
  const mentions = (pattern: RegExp) => pattern.test(description);
  return {
    ...parsed,
    institution: keep(parsed.institution),
    university: keep(parsed.university),
    course: keep(parsed.course),
    year: mentions(/year|\byr\b/i) ? keep(parsed.year) : "",
    semester: mentions(/sem/i) ? keep(parsed.semester) : "",
    subject: keep(parsed.subject),
    level: keep(parsed.level),
    units: parsed.units.map(keep).filter(Boolean).slice(0, 30),
    chapters: parsed.chapters.map(keep).filter(Boolean).slice(0, 30),
    topics: parsed.topics
      .map((t) => ({ name: keep(t.name), unit: keep(t.unit) }))
      .filter((t) => t.name)
      .slice(0, 60),
    instructions: parsed.instructions.slice(0, 1000),
  };
}

export async function readDescription(reader: AIProvider, description: string, fileNames: string[]): Promise<Parsed> {
  const reply = await askJson(reader, {
    purpose: "interpret",
    system: INTERPRET_SYSTEM,
    prompt: interpretPrompt(description, fileNames),
    schema: interpretSchema,
  });
  // A reply with none of the expected fields is not an understanding of the request.
  if (!("topics" in reply) && !("subject" in reply)) {
    throw new AppError("AI_INCOMPLETE", "The AI could not read your description. Please try again.", 502);
  }
  return keepStated(interpretItem.parse(reply), description);
}

/**
 * Pattern matching for demo mode, where no AI is available. It only recognises
 * common wording and the sample subjects, and the screen says so.
 */
export function readDescriptionBasic(description: string): Parsed {
  const find = (pattern: RegExp) => pattern.exec(description)?.[0].trim() ?? "";
  const every = (pattern: RegExp) => [...description.matchAll(pattern)].map((m) => m[0]);
  const count = /\b(\d{1,3})[\s-]*(?:[a-z]+[\s-]+){0,2}?(?:questions?|mcqs?)\b/i.exec(description);
  const minutes = /\b(\d{1,3})[\s-]*(?:minutes?|mins?)\b/i.exec(description);
  const level = find(/\b(easy|medium|hard|mixed|beginner|intermediate|advanced)\b/i).toLowerCase();
  const difficulty = ({ easy: "easy", beginner: "easy", medium: "medium", intermediate: "medium", hard: "hard", advanced: "hard", mixed: "mixed" } as const)[level as "easy"] ?? "unspecified";
  const key = demoSubjectFor(description);
  const ordinal = "(?:\\d(?:st|nd|rd|th)|first|second|third|fourth|final)";
  return interpretItem.parse({
    university: find(/\b(?:AKTU|(?:[A-Z][\w.&'-]* ){1,4}University)\b/),
    course: find(/\b(?:B\.? ?Tech|M\.? ?Tech|BCA|MCA|BBA|MBA|B\.? ?Com|M\.? ?Com|B\.? ?Sc|M\.? ?Sc|MBBS)(?![a-z])/i),
    year: find(new RegExp(`\\b${ordinal}[\\s-]+year\\b`, "i")),
    semester: find(new RegExp(`\\b${ordinal}[\\s-]+sem(?:ester)?\\b`, "i")),
    subject: key ? demoSubjectName(key) : "",
    units: every(/\bunit[\s-]*(?:\d+|[IVX]+)\b/gi),
    chapters: every(/\bchapter[\s-]*(?:\d+|[IVX]+)\b/gi),
    topics: [],
    questionCount: count ? Number(count[1]) : 0,
    difficulty,
    durationMinutes: minutes ? Number(minutes[1]) : 0,
    untimed: /\b(untimed|no time limit)\b/i.test(description),
    usesAttachedMaterial: /\b(my notes|attached|uploaded|study material|pdf)\b/i.test(description),
  });
}

/** When the student names no topics, finds them in the attached material itself. */
export async function findTopics(reader: AIProvider, request: string, pages: SourcePage[]): Promise<TopicName[]> {
  const reply = await askJson(reader, {
    purpose: "outline",
    system: "You list the topics that a supplied document actually explains. You never add topics from your own knowledge.",
    prompt: outlinePrompt(request, pages),
    schema: outlineSchema,
  });
  return asArray(reply.examinableTopics)
    .flatMap((raw) => {
      const parsed = outlineItem.safeParse(raw);
      // A topic is accepted only with a passage that really is in the material.
      if (!parsed.success || !verifyReferences([{ page: 0, quote: parsed.data.quote }], pages).length) return [];
      return [{ name: parsed.data.name, unit: parsed.data.unit.slice(0, 150) }];
    })
    .slice(0, 12);
}

