/** Parses "1-5, 8, 12-14" into sorted unique page numbers. Throws on invalid input. */
export function parsePageRange(input: string, pageCount: number): number[] {
  const text = input.trim();
  if (!text) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const pages = new Set<number>();
  for (const raw of text.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const match = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!match) throw new Error(`"${part}" is not a valid page or page range.`);
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start) throw new Error(`"${part}" is not a valid page range.`);
    if (end > pageCount) {
      throw new Error(`Page ${end} does not exist. This document has ${pageCount} page${pageCount === 1 ? "" : "s"}.`);
    }
    for (let p = start; p <= end; p++) pages.add(p);
  }
  if (pages.size === 0) throw new Error("Enter at least one page.");
  return [...pages].sort((a, b) => a - b);
}

/** Compact form of a page list: [1,2,3,5] -> "1-3, 5" */
export function formatPageList(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j + 1;
  }
  return parts.join(", ");
}
