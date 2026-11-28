import type { SourcePage, SourceRecord, SourceSection } from "@/lib/types";
import { formatPageList } from "@/lib/pages";
import { AppError } from "../errors";
import { docxToText } from "./docx";

export type Extracted = Pick<SourceRecord, "kind" | "pages" | "sections" | "warnings" | "realPages" | "pageCount" | "charCount">;

const MAX_PDF_PAGES = 1500;
const BLOCK_CHARS = 3000;
export const MIN_PAGE_CHARS = 25;
const MIN_DOCUMENT_CHARS = 200;

const visibleLength = (text: string) => text.replace(/\s+/g, "").length;
export const isEmptyPage = (page: SourcePage) => visibleLength(page.text) < MIN_PAGE_CHARS;

function clean(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdf(bytes: Buffer): Promise<{ pages: SourcePage[]; sections: SourceSection[]; failed: number[] }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // pdf.js takes ownership of the array it is given, so pass a copy.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, useSystemFonts: true });
  try {
    let doc;
    try {
      doc = await task.promise;
    } catch (error) {
      const name = (error as Error).name;
      if (name === "PasswordException") {
        throw new AppError("SOURCE_LOCKED", "This PDF is password protected. Remove the password and upload it again.", 422);
      }
      if (name === "InvalidPDFException" || name === "FormatError") {
        throw new AppError("SOURCE_CORRUPT", "This PDF is corrupted or is not a real PDF file, so it could not be read.", 422);
      }
      console.error("PDF could not be opened", error);
      throw new AppError("SOURCE_UNREADABLE", "This PDF could not be opened for text extraction.", 422);
    }
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new AppError("SOURCE_TOO_LARGE", `This PDF has ${doc.numPages} pages. Please upload a chapter or unit of at most ${MAX_PDF_PAGES} pages.`, 413);
    }
    const pages: SourcePage[] = [];
    const failed: number[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      try {
        const page = await doc.getPage(number);
        const content = await page.getTextContent();
        let text = "";
        for (const item of content.items) {
          if (!("str" in item)) continue;
          text += item.str + (item.hasEOL ? "\n" : "");
        }
        pages.push({ page: number, text: clean(text) });
        page.cleanup();
      } catch (error) {
        console.error(`Could not read PDF page ${number}`, error);
        failed.push(number);
        pages.push({ page: number, text: "" });
      }
    }

    // Chapters and sections from the PDF bookmarks, when the file has them.
    const marks: { title: string; page: number; depth: number }[] = [];
    try {
      type Node = NonNullable<Awaited<ReturnType<typeof doc.getOutline>>>[number];
      const walk = async (nodes: Node[], depth: number) => {
        for (const node of nodes) {
          if (marks.length >= 200) return;
          try {
            const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
            if (dest?.[0] !== undefined) {
              const index = typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]);
              marks.push({ title: node.title.trim(), page: index + 1, depth });
            }
          } catch {
            // A broken bookmark is not important.
          }
          if (depth < 1 && node.items?.length) await walk(node.items as Node[], depth + 1);
        }
      };
      await walk((await doc.getOutline()) ?? [], 0);
    } catch {
      // Bookmarks are optional.
    }
    const sections = marks.map((mark, i) => {
      const next = marks.slice(i + 1).find((m) => m.depth <= mark.depth);
      const endPage = next ? Math.max(mark.page, next.page - 1) : doc.numPages;
      return { title: (mark.depth ? "— " : "") + mark.title, startPage: mark.page, endPage };
    });
    return { pages, sections, failed };
  } finally {
    await task.destroy();
  }
}

/** Splits plain text into page-sized blocks at paragraph boundaries. */
export function paginateText(text: string): { pages: SourcePage[]; sections: SourceSection[] } {
  const blocks: string[] = [];
  for (const chunk of text.split("\f")) {
    let current = "";
    // A very long paragraph is cut so that no block grows without limit.
    const paragraphs = chunk.split(/\n\s*\n|\n(?=#{1,3} )/).flatMap((p) => p.match(new RegExp(`[\\s\\S]{1,${BLOCK_CHARS}}(?=\\s|$)|[\\s\\S]{1,${BLOCK_CHARS}}`, "g")) ?? []);
    for (const paragraph of paragraphs) {
      if (current && current.length + paragraph.length > BLOCK_CHARS) {
        blocks.push(current);
        current = "";
      }
      current += (current ? "\n\n" : "") + paragraph.trim();
    }
    if (current) blocks.push(current);
  }
  const pages = blocks.map((b, i) => ({ page: i + 1, text: clean(b) }));
  const marks: { title: string; page: number }[] = [];
  for (const page of pages) {
    for (const match of page.text.matchAll(/^#{1,3} +(.+)$/gm)) marks.push({ title: match[1]!.trim(), page: page.page });
  }
  const sections = marks.slice(0, 200).map((mark, i) => {
    const next = marks[i + 1];
    return { title: mark.title, startPage: mark.page, endPage: next ? Math.max(mark.page, next.page) : pages.length };
  });
  return { pages, sections };
}

export async function extractSource(fileName: string, bytes: Buffer): Promise<Extracted> {
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  const warnings: string[] = [];
  let kind: Extracted["kind"];
  let pages: SourcePage[];
  let sections: SourceSection[];

  if (bytes.length === 0) throw new AppError("SOURCE_EMPTY", "The file is empty.", 422);

  if (extension === "pdf") {
    kind = "pdf";
    // A PDF must declare itself near the start of the file.
    if (!bytes.subarray(0, 1024).includes("%PDF-")) {
      throw new AppError("SOURCE_CORRUPT", "This file has a .pdf name but is not a readable PDF.", 422);
    }
    const result = await extractPdf(bytes);
    ({ pages, sections } = result);
    if (result.failed.length) warnings.push(`Pages ${formatPageList(result.failed)} are damaged and could not be read.`);
  } else if (extension === "docx") {
    kind = "docx";
    let text: string;
    try {
      text = docxToText(bytes);
    } catch (error) {
      console.error("DOCX could not be read", error);
      throw new AppError("SOURCE_CORRUPT", "This Word document is damaged or is not a valid .docx file.", 422);
    }
    ({ pages, sections } = paginateText(text));
  } else if (extension === "txt" || extension === "md") {
    kind = "text";
    const text = bytes.toString("utf8");
    const bad = (text.match(/[�\u0000]/g) ?? []).length;
    if (bad > text.length * 0.02) {
      throw new AppError("SOURCE_UNREADABLE", "This file does not contain readable UTF-8 text.", 422);
    }
    ({ pages, sections } = paginateText(text.replace(/\r\n?/g, "\n")));
  } else {
    throw new AppError("SOURCE_TYPE", "Unsupported file type. Upload a PDF, Word (.docx), .txt or .md file.", 415);
  }

  const charCount = pages.reduce((sum, p) => sum + p.text.length, 0);
  const readable = pages.filter((p) => !isEmptyPage(p));
  if (readable.length === 0 || pages.reduce((sum, p) => sum + visibleLength(p.text), 0) < MIN_DOCUMENT_CHARS) {
    throw new AppError(
      "SOURCE_NO_TEXT",
      kind === "pdf"
        ? "No readable text was found. This PDF is probably scanned images. Please upload a text-based PDF (or run OCR on it first)."
        : "The document contains too little readable text to examine from.",
      422,
    );
  }
  const empty = pages.filter(isEmptyPage).map((p) => p.page);
  if (kind === "pdf" && empty.length) {
    warnings.push(`${empty.length} of ${pages.length} pages have no readable text (pages ${formatPageList(empty)}). They may be scanned images or figures and will not be used.`);
  }
  const odd = (pages.map((p) => p.text).join("").match(/[�-]/g) ?? []).length;
  if (odd > charCount * 0.02) {
    warnings.push("Some characters, possibly formulae or symbols, did not extract correctly. Check the text preview before relying on this file.");
  }

  return { kind, pages, sections, warnings, realPages: kind === "pdf", pageCount: pages.length, charCount };
}
