/** Turns free-text academic details into labels and stable identifiers. */
import type { ExamConfig, ExamRecord, SelectedTopic } from "./types";

export const normalizeName = (name: string) =>
  name.normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ").trim();

export function slug(name: string): string {
  const base = normalizeName(name).replace(/ /g, "-").slice(0, 60);
  if (base) return base;
  // Names made only of symbols still need a stable identifier.
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.codePointAt(0)!) >>> 0;
  return `x${hash.toString(36)}`;
}

/** "AKTU · B.Tech · 1st year", using only what the student gave. */
export function detailsLine(config: ExamConfig): string {
  const c = config.context ?? config;
  const extra = config.context;
  return [extra?.institution, c.university, c.course, extra?.year, c.semester].filter(Boolean).join(" · ");
}

export interface TopicName {
  name: string;
  unit: string;
}

/**
 * Gives topics identifiers. A subject or topic with the same name as an earlier
 * examination reuses its identifier, so history, analytics and revision connect.
 */
export function identify(subject: string, topics: TopicName[], exams: ExamRecord[]): { subjectId: string; topics: SelectedTopic[] } {
  const newestFirst = [...exams].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const same = newestFirst.filter((e) => normalizeName(e.config.subject) === normalizeName(subject));
  const subjectId = same[0]?.config.subjectId ?? slug(subject);
  const known = newestFirst.filter((e) => e.config.subjectId === subjectId).flatMap((e) => e.questions);

  const result = new Map<string, SelectedTopic>();
  for (const topic of topics) {
    const before = known.find((q) => normalizeName(q.topic) === normalizeName(topic.name));
    const unit = topic.unit || before?.unit || "General";
    const unitBefore = known.find((q) => normalizeName(q.unit) === normalizeName(unit));
    const topicId = before?.topicId ?? `${subjectId}.${slug(topic.name)}`;
    result.set(topicId, { topicId, topic: topic.name, unit, unitId: unitBefore?.unitId ?? `${subjectId}.${slug(unit)}` });
  }
  return { subjectId, topics: [...result.values()] };
}
