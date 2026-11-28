/**
 * Pure analytics. Every number shown in the app comes from these functions,
 * applied to examinations the student has actually completed.
 */
import { levelFor, STRONG_THRESHOLD, WEAK_THRESHOLD } from "./constants";
import type { ExamRecord, PerformanceLevel } from "./types";

export interface GroupStat {
  key: string;
  label: string;
  subjectId: string;
  subject: string;
  unitId?: string;
  unit?: string;
  topicId?: string;
  marks: number;
  maxMarks: number;
  percentage: number;
  questions: number;
  attempts: number;
  level: PerformanceLevel;
}

export interface TopicStat extends GroupStat {
  topicId: string;
  unitId: string;
  unit: string;
  /** Recency-weighted score: recent attempts count more. Used for revision. */
  mastery: number;
  latestPercentage: number;
  /** Change between the two most recent attempts on this topic. */
  change: number | null;
  gaps: string[];
  lastAttempted: string;
}

export interface ScorePoint {
  examId: string;
  date: string;
  subject: string;
  percentage: number;
}

export interface RevisionItem {
  subjectId: string;
  subject: string;
  unitId: string;
  unit: string;
  topicId: string;
  topic: string;
  percentage: number;
  level: PerformanceLevel;
  reason: string;
  gap: string;
  concepts: string[];
  practice: string;
  lastExamId: string;
}

export interface Insights {
  totalExams: number;
  averageScore: number | null;
  highestScore: number | null;
  progression: ScorePoint[];
  subjects: (GroupStat & { change: number | null })[];
  units: GroupStat[];
  topics: TopicStat[];
  strongTopics: TopicStat[];
  weakTopics: TopicStat[];
  trend: { recent: number; previous: number; change: number; window: number } | null;
  weakConcepts: { concept: string; topic: string; subject: string; count: number }[];
  revision: RevisionItem[];
  includesDemo: boolean;
  excludedDemo: number;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;
export const percent = (marks: number, max: number) => (max > 0 ? round1((marks / max) * 100) : 0);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

type Completed = ExamRecord & { report: NonNullable<ExamRecord["report"]> };

interface TopicAttempt {
  date: string;
  examId: string;
  marks: number;
  maxMarks: number;
  questions: number;
  gaps: string[];
  practice: string;
}

export function completedExams(exams: ExamRecord[]): Completed[] {
  return exams
    .filter((e): e is Completed => e.status === "completed" && !!e.report)
    .sort((a, b) => (a.completedAt ?? a.createdAt).localeCompare(b.completedAt ?? b.createdAt));
}

/**
 * In live mode demo attempts are left out so that sample scores never mix with
 * genuine AI marking. In demo mode they are the only data, so they are shown.
 */
export function buildInsights(all: ExamRecord[], options: { includeDemo: boolean }): Insights {
  const everything = completedExams(all);
  const exams = options.includeDemo ? everything : everything.filter((e) => !e.demo);

  const progression: ScorePoint[] = exams.map((e) => ({
    examId: e.id,
    date: e.completedAt ?? e.createdAt,
    subject: e.config.subject,
    percentage: e.report.percentage,
  }));
  const scores = progression.map((p) => p.percentage);

  type Acc = Omit<GroupStat, "percentage" | "level" | "attempts"> & { examIds: Set<string> };
  const subjects = new Map<string, Acc>();
  const units = new Map<string, Acc>();
  const topics = new Map<string, Acc & { history: Map<string, TopicAttempt> }>();

  const add = (map: Map<string, Acc>, key: string, seed: Omit<Acc, "marks" | "maxMarks" | "questions" | "examIds">, marks: number, max: number, examId: string) => {
    let entry = map.get(key);
    if (!entry) {
      entry = { ...seed, marks: 0, maxMarks: 0, questions: 0, examIds: new Set() };
      map.set(key, entry);
    }
    // Keep the most recently used names.
    Object.assign(entry, seed);
    entry.marks += marks;
    entry.maxMarks += max;
    entry.questions += 1;
    entry.examIds.add(examId);
    return entry;
  };

  for (const exam of exams) {
    const byQuestion = new Map(exam.report.evaluations.map((ev) => [ev.questionId, ev]));
    const { subjectId, subject } = exam.config;
    const date = exam.completedAt ?? exam.createdAt;
    for (const q of exam.questions) {
      const ev = byQuestion.get(q.id);
      if (!ev) continue;
      const base = { subjectId, subject };
      add(subjects, subjectId, { ...base, key: subjectId, label: subject }, ev.marksAwarded, q.marks, exam.id);
      const unitKey = `${subjectId}|${q.unitId}`;
      add(units, unitKey, { ...base, key: unitKey, label: q.unit, unitId: q.unitId, unit: q.unit }, ev.marksAwarded, q.marks, exam.id);
      const topicKey = `${subjectId}|${q.topicId}`;
      if (!topics.has(topicKey)) {
        topics.set(topicKey, { ...base, key: topicKey, label: q.topic, marks: 0, maxMarks: 0, questions: 0, examIds: new Set(), history: new Map() });
      }
      add(topics, topicKey, { ...base, key: topicKey, label: q.topic, unitId: q.unitId, unit: q.unit, topicId: q.topicId }, ev.marksAwarded, q.marks, exam.id);
      const history = topics.get(topicKey)!.history;
      let attempt = history.get(exam.id);
      if (!attempt) {
        const practice = exam.report.recommendations.find((r) => r.topicId === q.topicId)?.practice ?? "";
        attempt = { date, examId: exam.id, marks: 0, maxMarks: 0, questions: 0, gaps: [], practice };
        history.set(exam.id, attempt);
      }
      attempt.marks += ev.marksAwarded;
      attempt.maxMarks += q.marks;
      attempt.questions += 1;
      attempt.gaps.push(...ev.gaps);
    }
  }

  const finish = (acc: Acc): GroupStat => {
    const { examIds, ...rest } = acc;
    const percentage = percent(acc.marks, acc.maxMarks);
    return { ...rest, marks: round1(acc.marks), percentage, level: levelFor(percentage), attempts: examIds.size };
  };

  const subjectStats = [...subjects.values()]
    .map((acc) => {
      const own = exams.filter((e) => e.config.subjectId === acc.subjectId).map((e) => e.report.percentage);
      const change = own.length >= 2 ? round1(own[own.length - 1]! - own[own.length - 2]!) : null;
      return { ...finish(acc), change };
    })
    .sort((a, b) => b.percentage - a.percentage);

  const topicStats: TopicStat[] = [...topics.values()].map((acc) => {
    const { history, ...group } = acc;
    const attempts = [...history.values()].sort((a, b) => b.date.localeCompare(a.date));
    let weightedMarks = 0;
    let weightedMax = 0;
    attempts.forEach((a, i) => {
      const weight = 0.5 ** i;
      weightedMarks += a.marks * weight;
      weightedMax += a.maxMarks * weight;
    });
    const mastery = percent(weightedMarks, weightedMax);
    const latest = attempts[0]!;
    const previous = attempts[1];
    const latestPercentage = percent(latest.marks, latest.maxMarks);
    // Gaps from the two most recent attempts only, so fixed problems drop away.
    const gaps = unique(attempts.slice(0, 2).flatMap((a) => a.gaps)).slice(0, 6);
    return {
      ...finish(group),
      topicId: acc.topicId!,
      unitId: acc.unitId!,
      unit: acc.unit!,
      level: levelFor(mastery),
      mastery,
      latestPercentage,
      change: previous ? round1(latestPercentage - percent(previous.marks, previous.maxMarks)) : null,
      gaps,
      lastAttempted: latest.date,
    };
  });
  topicStats.sort((a, b) => a.mastery - b.mastery);

  const weakTopics = topicStats.filter((t) => t.mastery < STRONG_THRESHOLD);
  const strongTopics = topicStats.filter((t) => t.mastery >= STRONG_THRESHOLD).reverse();

  const revision: RevisionItem[] = weakTopics.map((t) => {
    const attempts = [...topics.get(t.key)!.history.values()].sort((a, b) => b.date.localeCompare(a.date));
    const latest = attempts[0]!;
    const reason =
      `Scored ${round1(latest.marks)} of ${latest.maxMarks} marks in the latest attempt on this topic` +
      (attempts.length > 1 ? `; recent-weighted score across ${attempts.length} attempts is ${t.mastery}%.` : ".") +
      (t.mastery < WEAK_THRESHOLD ? " This is below the 50% mastery line." : " This is below the 75% strong line.");
    return {
      subjectId: t.subjectId,
      subject: t.subject,
      unitId: t.unitId,
      unit: t.unit,
      topicId: t.topicId,
      topic: t.label,
      percentage: t.mastery,
      level: t.level,
      reason,
      gap: t.gaps[0] ?? "Answers were incomplete compared with the marking scheme.",
      concepts: t.gaps,
      practice:
        latest.practice ||
        `Rewrite the model answers for the questions you lost marks on, then attempt a new examination on "${t.label}".`,
      lastExamId: latest.examId,
    };
  });

  const concepts = new Map<string, Insights["weakConcepts"][number]>();
  for (const t of weakTopics) {
    for (const gap of [...topics.get(t.key)!.history.values()].flatMap((a) => a.gaps)) {
      if (!t.gaps.includes(gap)) continue;
      const key = `${t.key}|${gap.toLowerCase()}`;
      const found = concepts.get(key);
      if (found) found.count += 1;
      else concepts.set(key, { concept: gap, topic: t.label, subject: t.subject, count: 1 });
    }
  }

  let trend: Insights["trend"] = null;
  if (scores.length >= 2) {
    const window = Math.min(3, Math.floor(scores.length / 2));
    const recent = round1(mean(scores.slice(-window)));
    const previous = round1(mean(scores.slice(-window * 2, -window)));
    trend = { recent, previous, change: round1(recent - previous), window };
  }

  return {
    totalExams: exams.length,
    averageScore: scores.length ? round1(mean(scores)) : null,
    highestScore: scores.length ? Math.max(...scores) : null,
    progression,
    subjects: subjectStats,
    units: [...units.values()].map(finish).sort((a, b) => a.percentage - b.percentage),
    topics: topicStats,
    strongTopics,
    weakTopics,
    trend,
    weakConcepts: [...concepts.values()].sort((a, b) => b.count - a.count).slice(0, 12),
    revision,
    includesDemo: exams.some((e) => e.demo),
    excludedDemo: everything.length - exams.length,
  };
}

export function unique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const key = v.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
