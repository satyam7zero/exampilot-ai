/** Minimal .docx text reader: opens the zip container and reads word/document.xml. */
import { inflateRawSync } from "node:zlib";

const MAX_XML_BYTES = 60 * 1024 * 1024;

export function readZipEntry(buffer: Buffer, wanted: string): Buffer | null {
  // Find the "end of central directory" record, searching backwards.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Not a zip file");
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Damaged zip directory");
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name === wanted) {
      const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
      const data = buffer.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_XML_BYTES });
      throw new Error("Unsupported zip compression");
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (whole, code: string) => {
    if (code[0] !== "#") return named[code] ?? whole;
    const value = code[1] === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return value <= 0x10ffff ? String.fromCodePoint(value) : whole;
  });
}

/** Returns plain text where headings are prefixed with "# ". */
export function docxToText(buffer: Buffer): string {
  const entry = readZipEntry(buffer, "word/document.xml");
  if (!entry) throw new Error("word/document.xml is missing");
  const xml = entry.toString("utf8");
  const paragraphs = xml.split(/<\/w:p>/);
  return paragraphs
    .map((p) => {
      let text = "";
      const token = /<(?:w|m):t(?:\s[^>]*)?>([^<]*)<\/(?:w|m):t>|<w:tab\s*\/>|<w:br\s*\/>/g;
      for (let m = token.exec(p); m; m = token.exec(p)) {
        if (m[1] !== undefined) text += decodeEntities(m[1]);
        else text += m[0].startsWith("<w:tab") ? "\t" : "\n";
      }
      const heading = /<w:pStyle\s+w:val="(?:Heading|Title)[^"]*"/.test(p);
      return heading && text.trim() ? `# ${text.trim()}` : text;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
