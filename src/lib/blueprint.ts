/**
 * Decides, before the AI is called, which topic and difficulty each question has.
 * This guarantees the exact question count, rising difficulty and topic coverage.
 */
import type { Difficulty, DifficultySetting, SelectedTopic } from "./types";

export interface Slot {
  slot: number;
  topic: SelectedTopic;
  difficulty: Difficulty;
}

export function difficultySequence(setting: DifficultySetting, count: number): Difficulty[] {
  const shares: Record<DifficultySetting, [number, number, number]> = {
    easy: [1, 0, 0],
    medium: [0.2, 0.8, 0],
    hard: [0, 0.2, 0.8],
    mixed: [0.3, 0.4, 0.3],
  };
  const [easyShare, mediumShare] = shares[setting];
  const easyEnd = Math.round(count * easyShare);
  const mediumEnd = Math.round(count * (easyShare + mediumShare));
  return Array.from({ length: count }, (_, i) => (i < easyEnd ? "easy" : i < mediumEnd ? "medium" : "hard"));
}

/** Orders topics so that consecutive picks come from different units. */
function interleaveByUnit(topics: SelectedTopic[]): SelectedTopic[] {
  const groups = new Map<string, SelectedTopic[]>();
  for (const t of topics) groups.set(t.unitId, [...(groups.get(t.unitId) ?? []), t]);
  const queues = [...groups.values()];
  const result: SelectedTopic[] = [];
  for (let i = 0; result.length < topics.length; i++) {
    for (const queue of queues) if (queue[i]) result.push(queue[i]!);
  }
  return result;
}

/**
 * Every topic gets one question before any topic gets a second, while weights
 * (higher = weaker topic) decide where the extra questions go.
 */
export function allocateTopics(topics: SelectedTopic[], count: number, weights: Map<string, number> = new Map()): SelectedTopic[] {
  const weightOf = (t: SelectedTopic) => weights.get(t.topicId) ?? 1;
  // Stable sort: with equal weights the unit interleaving is preserved.
  const ordered = interleaveByUnit(topics).sort((a, b) => weightOf(b) - weightOf(a));
  const picked: SelectedTopic[] = ordered.slice(0, count);
  const used = new Map(picked.map((t) => [t.topicId, 1]));
  while (picked.length < count) {
    let best = ordered[0]!;
    let bestScore = -1;
    for (const t of ordered) {
      const score = weightOf(t) / ((used.get(t.topicId) ?? 0) + 1);
      if (score > bestScore) {
        best = t;
        bestScore = score;
      }
    }
    picked.push(best);
    used.set(best.topicId, (used.get(best.topicId) ?? 0) + 1);
  }
  return picked;
}

export function buildBlueprint(topics: SelectedTopic[], count: number, setting: DifficultySetting, weights?: Map<string, number>): Slot[] {
  if (topics.length === 0) throw new Error("Select at least one topic.");
  const difficulties = difficultySequence(setting, count);
  const allocated = allocateTopics(topics, count, weights);
  // Round-robin so repeated topics are spread out and not asked back to back.
  const buckets = new Map<string, SelectedTopic[]>();
  for (const t of allocated) buckets.set(t.topicId, [...(buckets.get(t.topicId) ?? []), t]);
  const spread: SelectedTopic[] = [];
  for (let i = 0; spread.length < allocated.length; i++) {
    for (const bucket of buckets.values()) if (bucket[i]) spread.push(bucket[i]!);
  }
  return spread.map((topic, i) => ({ slot: i + 1, topic, difficulty: difficulties[i]! }));
}
