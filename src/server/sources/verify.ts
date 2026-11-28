/**
 * Checks that a quotation the AI cites really appears in the supplied material.
 * This runs in ordinary code, so it cannot be talked round by the model.
 */
import type { SourcePage, SourceReference } from "@/lib/types";

const words = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[-‐]\s*\n\s*/g, "") // re-join words hyphenated across lines
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Comparison form that ignores spacing and punctuation differences from PDF extraction. */
const squash = (text: string) => words(text).join("");

const MIN_QUOTE_CHARS = 20;

function closeMatch(quote: string[], page: string[]): boolean {
  if (quote.length < 8) return false;
  // Allow a few extraction differences, but only inside one passage of similar length.
  const size = Math.ceil(quote.length * 1.15);
  const needed = Math.ceil(quote.length * 0.9);
  for (let start = 0; start < page.length; start++) {
    if (page[start] !== quote[0] && page[start + 1] !== quote[1]) continue;
    // Longest common subsequence keeps the word order meaningful.
    const window = page.slice(start, start + size);
    let row = new Array<number>(window.length + 1).fill(0);
    for (const q of quote) {
      const next = [0];
      for (let j = 1; j <= window.length; j++) {
        next[j] = q === window[j - 1] ? row[j - 1]! + 1 : Math.max(row[j]!, next[j - 1]!);
      }
      row = next;
    }
    if (row[window.length]! >= needed) return true;
  }
  return false;
}

/** Returns only the references that are found, with the page number corrected if needed. */
export function verifyReferences(references: SourceReference[], pages: SourcePage[]): SourceReference[] {
  const indexed = pages.map((p) => ({ page: p.page, squashed: squash(p.text), words: words(p.text) }));
  const verified: SourceReference[] = [];
  for (const reference of references) {
    const quote = squash(reference.quote);
    if (quote.length < MIN_QUOTE_CHARS) continue;
    const ordered = [...indexed].sort((a, b) => Number(b.page === reference.page) - Number(a.page === reference.page));
    const hit =
      ordered.find((p) => p.squashed.includes(quote)) ?? ordered.find((p) => closeMatch(words(reference.quote), p.words));
    if (hit) verified.push({ page: hit.page, quote: reference.quote.trim() });
  }
  return verified;
}
