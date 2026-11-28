import type { SelectedTopic, SourcePage, SourceRecord } from "@/lib/types";
import { formatPageList, parsePageRange } from "@/lib/pages";
import { AppError } from "../errors";
import { isEmptyPage } from "./extract";

const STOP_WORDS = new Set(["the", "and", "for", "with", "from", "basics", "introduction", "unit", "types", "applications", "properties", "basic"]);

export function keywords(text: string): string[] {
  return [...new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP_WORDS.has(w)))];
}

/**
 * Chooses the pages that will be sent to the examiner. If the selection is too
 * long for one request, the pages that mention the topics most are kept and the
 * student is told exactly which ones.
 */
export function selectPages(
  source: SourceRecord,
  pageRange: string,
  topics: SelectedTopic[],
  maxChars = Number(process.env.SOURCE_MAX_CHARS) || 120_000,
): { pages: SourcePage[]; notices: string[] } {
  let numbers: number[];
  try {
    numbers = parsePageRange(pageRange, source.pageCount);
  } catch (error) {
    throw new AppError("PAGE_RANGE", (error as Error).message);
  }
  const wanted = new Set(numbers);
  const chosen = source.pages.filter((p) => wanted.has(p.page));
  const readable = chosen.filter((p) => !isEmptyPage(p));
  const notices: string[] = [];
  if (readable.length === 0) {
    throw new AppError("SOURCE_NO_TEXT", "None of the selected pages contain readable text. Choose different pages.", 422);
  }
  const unreadable = chosen.filter(isEmptyPage).map((p) => p.page);
  if (unreadable.length) notices.push(`Selected pages ${formatPageList(unreadable)} have no readable text and were not used.`);

  const total = readable.reduce((sum, p) => sum + p.text.length, 0);
  if (total <= maxChars) return { pages: readable, notices };

  // Rank pages separately for every topic, then take them in turns.
  const ranked = topics.map((t) => {
    const words = keywords(t.topic);
    return readable
      .map((p) => {
        const text = p.text.toLowerCase();
        let score = words.reduce((s, w) => s + Math.min(text.split(w).length - 1, 8), 0);
        if (text.includes(t.topic.toLowerCase())) score += 20;
        return { p, score: score / Math.sqrt(Math.max(p.text.length, 500)) };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score);
  });
  const picked = new Map<number, SourcePage>();
  let used = 0;
  const take = (p: SourcePage) => {
    if (picked.has(p.page) || used >= maxChars) return;
    const text = p.text.slice(0, maxChars - used);
    picked.set(p.page, { page: p.page, text });
    used += text.length;
  };
  for (let i = 0; used < maxChars && ranked.some((r) => r[i]); i++) {
    for (const list of ranked) if (list[i]) take(list[i]!.p);
  }
  // No page matched any topic word: fall back to the start of the selection.
  if (picked.size === 0) readable.forEach(take);
  const pages = [...picked.values()].sort((a, b) => a.page - b.page);
  notices.push(
    `The selected material is too long for one examination, so the ${pages.length} most relevant of ${readable.length} readable pages were used (pages ${formatPageList(pages.map((p) => p.page))}). Narrow the page range to control this.`,
  );
  return { pages, notices };
}

export interface Chosen {
  source: SourceRecord;
  pageRange: string;
}

/**
 * Combines several documents into one set of examination material, sharing the
 * size limit between them in proportion to their length.
 */
export function selectFromSources(
  chosen: Chosen[],
  topics: SelectedTopic[],
  maxChars = Number(process.env.SOURCE_MAX_CHARS) || 120_000,
): { pages: SourcePage[]; notices: string[] } {
  const only = chosen.length === 1 ? chosen[0] : undefined;
  if (only) return selectPages(only.source, only.pageRange, topics, maxChars);

  const named = <T,>(name: string, task: () => T): T => {
    try {
      return task();
    } catch (error) {
      if (error instanceof AppError) throw new AppError(error.code, `${name}: ${error.message}`, error.status);
      throw error;
    }
  };
  // First measure what each selection holds in full.
  const sizes = chosen.map(({ source, pageRange }) =>
    named(source.name, () => selectPages(source, pageRange, topics, Number.MAX_SAFE_INTEGER).pages.reduce((s, p) => s + p.text.length, 0)),
  );
  const total = sizes.reduce((a, b) => a + b, 0);
  // Short documents are kept whole and the longer ones share what remains.
  const budgets = [...sizes];
  if (total > maxChars) {
    let remaining = maxChars;
    const order = sizes.map((size, i) => ({ size, i })).sort((a, b) => a.size - b.size);
    order.forEach(({ size, i }, position) => {
      budgets[i] = Math.min(size, Math.floor(remaining / (order.length - position)));
      remaining -= budgets[i]!;
    });
  }
  const pages: SourcePage[] = [];
  const notices: string[] = [];
  chosen.forEach(({ source, pageRange }, i) => {
    const result = named(source.name, () => selectPages(source, pageRange, topics, budgets[i]!));
    notices.push(...result.notices.map((n) => `${source.name}: ${n}`));
    for (const p of result.pages) pages.push({ page: pages.length + 1, text: p.text, source: source.name, sourcePage: p.page });
  });
  return { pages, notices };
}
