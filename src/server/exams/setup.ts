/** Turns a description, attachments and settings into the examination the student confirms. */
import { buildInsights, unique, type TopicStat } from "@/lib/analytics";
import { identify } from "@/lib/context";
import { DIFFICULTY_LABEL, MAX_DURATION_MINUTES, MAX_QUESTIONS } from "@/lib/constants";
import { formatPageList, parsePageRange } from "@/lib/pages";
import type { DifficultySetting, ExamConfig, ExamContext, ExamMode, ExamRecord, Interpretation, SetupRequest } from "@/lib/types";
import { aiSetup } from "../ai";
import { DEMO_UNAVAILABLE, demoSubject, demoSubjectName } from "../ai/demo";
import { findTopics, readDescription, readDescriptionBasic } from "../ai/interpret";
import { interpretItem } from "../ai/schemas";
import { AppError } from "../errors";
import { getProfile } from "../library";
import { selectFromSources, type Chosen } from "../sources/select";
import { repository } from "../storage";
import { loadSources } from "./sources";

/** Context saved with an earlier examination, including ones from the old setup form. */
function contextOf(config: ExamConfig): ExamContext {
  return (
    config.context ?? {
      university: config.university || undefined,
      course: config.course || undefined,
      semester: config.semester || undefined,
      subject: config.subject,
    }
  );
}

const compact = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => (Array.isArray(v) ? v.length : v))) as Partial<T>;

function revisionTopics(request: NonNullable<SetupRequest["revision"]>, stats: TopicStat[]): TopicStat[] {
  const own = stats.filter((t) => t.subjectId === request.subjectId);
  if (request.topicId) return own.filter((t) => t.topicId === request.topicId);
  if (request.unitId) return own.filter((t) => t.unitId === request.unitId);
  if (request.focus === "weak") return own.filter((t) => t.mastery < 75);
  if (request.focus === "incorrect") return own.filter((t) => t.marks < t.maxMarks);
  return own;
}

export async function interpretSetup(request: SetupRequest): Promise<Interpretation> {
  const ai = aiSetup();
  const demo = !ai.writer;
  const [profile, exams] = await Promise.all([getProfile(), repository().exams.list()]);
  const warnings: string[] = [];
  const problems: string[] = [];
  const { description, revision } = request;

  // ----- Attached material -----
  const attached = await loadSources(request.sources);

  // ----- Revision of earlier results -----
  let previous: ExamRecord | undefined;
  let revised: TopicStat[] = [];
  if (revision) {
    const insights = buildInsights(exams, { includeDemo: demo });
    revised = revisionTopics(revision, insights.topics);
    previous = exams
      .filter((e) => e.config.subjectId === revision.subjectId && e.status === "completed" && (demo || !e.demo))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!previous || !revised.length) {
      throw new AppError("NOTHING_TO_REVISE", "There are no matching results to revise. Describe a new examination instead.", 422);
    }
  }

  // ----- Understand the description -----
  if (!description && !attached.length && !revision) {
    throw new AppError("NOTHING_DESCRIBED", "Describe what you want to be examined on, or attach study material.");
  }
  const parsed = !description
    ? interpretItem.parse({})
    : demo
      ? readDescriptionBasic(description)
      : await readDescription(ai.writer!, description, attached.map((a) => a.source.name));

  // ----- Settings: a control the student set wins, then the message, then defaults -----
  const choose = <T,>(label: string, control: T | undefined, message: T | undefined, fallback: T, show: (v: T) => string) => {
    if (control !== undefined) {
      if (message !== undefined && message !== control) {
        warnings.push(`Your message says ${show(message)} for ${label}, but the control is set to ${show(control)}, so ${show(control)} is used.`);
      }
      return { value: control, from: "" };
    }
    return message !== undefined ? { value: message, from: "from your message" } : { value: fallback, from: "default" };
  };

  const count = choose("the number of questions", request.questionCount, parsed.questionCount > 0 ? parsed.questionCount : undefined, profile.defaultQuestionCount, String);
  if (count.value > MAX_QUESTIONS) problems.push(`One examination can have at most ${MAX_QUESTIONS} questions. Set a smaller number.`);

  const score = revised.length ? Math.round(revised.reduce((s, t) => s + t.mastery, 0) / revised.length) : null;
  const suggested: DifficultySetting | null = score === null ? null : score < 50 ? "easy" : score < 75 ? "medium" : "hard";
  const difficulty = choose(
    "difficulty",
    request.difficulty,
    parsed.difficulty === "unspecified" ? undefined : parsed.difficulty,
    suggested ?? profile.defaultDifficulty,
    (d) => DIFFICULTY_LABEL[d],
  );
  if (suggested && difficulty.from === "default") difficulty.from = `suggested from your ${score}% on these topics`;

  const statedTime = parsed.durationMinutes > 0 ? Math.min(parsed.durationMinutes, MAX_DURATION_MINUTES) : parsed.untimed ? null : undefined;
  const duration = choose<number | null>("the time limit", request.durationMinutes, statedTime, profile.defaultDuration, (m) => (m ? `${m} minutes` : "untimed"));

  // ----- Source mode -----
  const mode: ExamMode = request.mode ?? (attached.length && !demo ? "source" : "syllabus");
  if (mode === "source") {
    if (demo) problems.push("Source-restricted examinations need an AI API key. Demo mode cannot examine from your documents.");
    else if (!attached.length) problems.push("Attach the study material for a source-restricted examination.");
  } else {
    if (attached.length) {
      warnings.push(demo ? "Demo mode does not use your attached files: it only has fixed sample questions." : "Your attached files will not be used, because general knowledge mode is selected.");
    } else if (parsed.usesAttachedMaterial) {
      if (request.mode === "syllabus") warnings.push("Your message mentions study material, but you chose general knowledge mode and nothing is attached.");
      else problems.push("Your message mentions study material, but nothing is attached. Attach it, or switch Material to “General knowledge”.");
    }
    if (revision && previous!.config.mode === "source" && !attached.length) {
      warnings.push("The earlier examination used your documents. Attach them to revise from the same material.");
    }
  }

  // A page range written in the message applies when there is exactly one document.
  if (parsed.pageRange && attached.length === 1 && !attached[0]!.pageRange && mode === "source") {
    try {
      attached[0]!.pageRange = formatPageList(parsePageRange(parsed.pageRange, attached[0]!.source.pageCount));
    } catch (error) {
      problems.push(`The pages in your message cannot be used: ${(error as Error).message}`);
    }
  } else if (parsed.pageRange && attached.length > 1 && attached.every((a) => !a.pageRange)) {
    warnings.push("You mentioned pages but attached several documents. Set the pages on the document they belong to.");
  }

  // ----- Context and topics -----
  const stated: ExamContext = compact({
    institution: parsed.institution,
    university: parsed.university,
    course: parsed.course,
    year: parsed.year,
    semester: parsed.semester,
    subject: parsed.subject,
    level: parsed.level,
    units: unique(parsed.units),
    chapters: unique(parsed.chapters),
    instructions: parsed.instructions,
    mcq: parsed.mcq === "default" ? undefined : parsed.mcq,
  });
  const context: ExamContext = revision
    ? { ...contextOf(previous!.config), ...compact({ instructions: stated.instructions, mcq: stated.mcq }) }
    : stated;

  if (revision && (parsed.topics.length || parsed.subject)) {
    warnings.push("A revision examination covers the topics from your earlier results. For other topics, start a different examination.");
  }

  const sections = [...(context.units ?? []), ...(context.chapters ?? [])];
  const onlySection = sections.length === 1 ? sections[0]! : "";
  let topicNames = parsed.topics.map((t) => ({ name: t.name, unit: t.unit || onlySection }));
  let topicsFrom = "";
  const sourceChosen: Chosen[] = mode === "source" && !demo ? attached : [];

  if (!revision && !topicNames.length) {
    if (sourceChosen.length && !problems.length) {
      const request = [context.subject, ...sections, context.instructions].filter(Boolean).join(", ");
      const hints = [context.subject, ...sections].filter(Boolean).map((t) => ({ topicId: t!, topic: t!, unitId: "", unit: "" }));
      const selected = selectFromSources(sourceChosen, hints);
      warnings.push(...selected.notices);
      topicNames = await findTopics(ai.writer!, request, selected.pages);
      topicsFrom = " (found in your material)";
      if (!topicNames.length) {
        problems.push("No matching topics could be found in the attached material. Name the topics in your description, or attach the pages that cover them.");
      }
    } else if (mode === "syllabus" && context.subject) {
      topicNames = [{ name: context.subject, unit: "" }];
      if (sections.length) {
        // Unit numbering differs between institutions, so it cannot be guessed.
        if (!demo) problems.push(`${sections.join(", ")} means different content at different institutions. Name its topics, or attach your notes.`);
      } else warnings.push("No topics were named, so the examination covers the subject broadly.");
    } else if (mode === "syllabus" && !demo) {
      problems.push("Name the subject or topics you want to be examined on, or attach study material.");
    }
  }

  const title =
    context.subject ||
    topicNames[0]?.name ||
    sections[0] ||
    attached[0]?.source.name.replace(/\.[^.]+$/, "") ||
    "Examination";
  const identified = revision
    ? { subjectId: previous!.config.subjectId, topics: revised.map((t) => ({ topicId: t.topicId, topic: t.label, unitId: t.unitId, unit: t.unit })) }
    : identify(title, topicNames, exams);

  let config: ExamConfig = {
    university: context.university ?? "",
    course: context.course ?? "",
    semester: context.semester ?? "",
    subjectId: identified.subjectId,
    subject: revision ? previous!.config.subject : title,
    topics: identified.topics,
    mode,
    description: description || undefined,
    context,
    sources: mode === "source" ? attached.map((a) => ({ id: a.source.id, name: a.source.name, pageRange: a.pageRange })) : undefined,
    questionCount: Math.min(count.value, MAX_QUESTIONS),
    difficulty: difficulty.value,
    durationMinutes: duration.value,
    focus: revision?.focus === "weak" || revision?.focus === "incorrect" ? revision.focus : "standard",
  };

  if (demo) {
    const key = demoSubject(config);
    if (!key) problems.push(DEMO_UNAVAILABLE);
    else {
      config = { ...config, subjectId: key, subject: demoSubjectName(key) };
      if (!config.topics.length) config.topics = identify(config.subject, [{ name: config.subject, unit: "" }], exams).topics;
      warnings.push(`Demo mode reads descriptions by simple pattern matching, not AI. You will get up to 5 fixed sample questions for ${config.subject}.`);
    }
  }
  if (config.topics.length > config.questionCount) {
    warnings.push(`There are ${config.topics.length} topics but ${config.questionCount} questions, so not every topic will be examined.`);
  }

  // Only details that were given or found are listed.
  const note = (text: string, from: string) => (from ? `${text} (${from})` : text);
  const rows: [string, string | undefined][] = [
    ["Institution", context.institution],
    ["University", context.university],
    ["Course", context.course],
    ["Year", context.year],
    ["Semester", context.semester],
    ["Subject", context.subject],
    ["Level", context.level],
    ["Unit", context.units?.join(", ")],
    ["Chapter", context.chapters?.join(", ")],
    [`Topics${topicsFrom}`, (revision || parsed.topics.length || topicsFrom) ? config.topics.map((t) => t.topic).join(", ") : undefined],
    ["Instructions", context.instructions],
    ["Multiple choice", context.mcq === "only" ? "Only multiple choice" : context.mcq === "none" ? "None" : undefined],
    [
      "Source",
      mode === "source"
        ? attached.length
          ? `${attached.length} uploaded document${attached.length === 1 ? "" : "s"} only: ${attached.map((a) => a.source.name + (a.pageRange ? ` (${a.source.realPages ? "pages" : "parts"} ${a.pageRange})` : "")).join(", ")}`
          : undefined
        : demo
          ? "Demo sample questions"
          : "General AI knowledge (no document)",
    ],
    ["Questions", note(String(count.value), count.from)],
    ["Difficulty", note(DIFFICULTY_LABEL[difficulty.value], difficulty.from)],
    ["Time limit", note(duration.value ? `${duration.value} minutes` : "Untimed", duration.from)],
  ];

  return {
    config,
    rows: rows.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    warnings: [...new Set(warnings)],
    problems,
    reader: !description ? "history" : demo ? "basic" : "ai",
  };
}
