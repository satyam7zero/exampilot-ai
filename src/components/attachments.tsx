"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { MAX_ATTACHMENTS, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { formatPageList, parsePageRange } from "@/lib/pages";
import type { SourceRecord, SourceSummary } from "@/lib/types";
import { Alert, Button, Dialog, Field, inputClass } from "./ui";

export const ACCEPTED_FILES = ".pdf,.docx,.txt,.md";

export interface Attachment {
  source: SourceSummary;
  /** e.g. "1-5, 8". Empty means the whole document. */
  pageRange: string;
}

export function rangeError({ source, pageRange }: Attachment): string {
  try {
    parsePageRange(pageRange, source.pageCount);
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}

/** The study material chosen for one examination, and the uploading of new files. */
export function useAttachments(initialUploads: SourceSummary[]) {
  const [items, setItems] = useState<Attachment[]>([]);
  const [uploads, setUploads] = useState(initialUploads);
  const [uploading, setUploading] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  // Kept outside state so that files added while others are uploading still respect the limit.
  const count = useRef(0);
  const busy = useRef(false);
  const queue = useRef<File[]>([]);
  count.current = items.length;

  const full = `At most ${MAX_ATTACHMENTS} documents can be attached.`;

  async function add(files: File[]) {
    queue.current.push(...files);
    if (busy.current) return;
    busy.current = true;
    setErrors([]);
    for (let file = queue.current.shift(); file; file = queue.current.shift()) {
      let failure = "";
      if (count.current >= MAX_ATTACHMENTS) failure = full;
      else if (file.size > MAX_UPLOAD_BYTES) failure = `The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Upload a chapter or unit instead.`;
      else {
        setUploading(file.name);
        try {
          const form = new FormData();
          form.set("file", file);
          const source = await api<SourceSummary>("/api/sources", { method: "POST", body: form });
          count.current += 1;
          setUploads((list) => [source, ...list]);
          setItems((list) => [...list, { source, pageRange: "" }]);
        } catch (e) {
          failure = (e as Error).message;
        }
      }
      // A file that failed is never listed as attached.
      if (failure) {
        const message = `${file.name} was not attached. ${failure}`;
        setErrors((list) => [...list, message]);
      }
    }
    busy.current = false;
    setUploading("");
  }

  return {
    items,
    uploading,
    errors,
    add,
    unattached: uploads.filter((u) => !items.some((i) => i.source.id === u.id)),
    attach(id: string) {
      const source = uploads.find((u) => u.id === id);
      if (!source || items.some((i) => i.source.id === id)) return;
      if (items.length >= MAX_ATTACHMENTS) return setErrors([full]);
      setErrors([]);
      setItems([...items, { source, pageRange: "" }]);
    },
    remove(id: string) {
      setErrors([]);
      setItems((list) => list.filter((i) => i.source.id !== id));
    },
    setRange(id: string, pageRange: string) {
      setItems((list) => list.map((i) => (i.source.id === id ? { ...i, pageRange } : i)));
    },
  };
}

function Item({ item, onRange, onRemove, onPreview }: { item: Attachment; onRange: (range: string) => void; onRemove: () => void; onPreview: () => void }) {
  const { source, pageRange } = item;
  const [open, setOpen] = useState(false);
  const [sections, setSections] = useState<number[]>([]);
  const unit = source.realPages ? "page" : "part";
  const error = rangeError(item);

  function toggleSection(index: number) {
    const next = sections.includes(index) ? sections.filter((x) => x !== index) : [...sections, index];
    setSections(next);
    const pages = next.flatMap((n) => {
      const s = source.sections[n]!;
      return Array.from({ length: s.endPage - s.startPage + 1 }, (_, k) => s.startPage + k);
    });
    onRange(formatPageList(pages));
  }

  return (
    <li className="rounded-lg border border-slate-200 bg-slate-50">
      <div className="flex flex-wrap items-start justify-end gap-2 p-2 pl-3">
        <div className="w-full min-w-0 text-sm sm:w-auto sm:flex-1">
          <p className="font-medium break-all">{source.name}</p>
          <p className="text-xs text-slate-500">
            Read: {plural(source.pageCount, unit)}
            {pageRange && !error ? ` · using ${unit}s ${pageRange}` : ""}
          </p>
        </div>
        <Button small variant="ghost" aria-expanded={open} aria-label={`${unit === "page" ? "Pages" : "Parts"} and preview of ${source.name}`} onClick={() => setOpen(!open)}>
          {unit === "page" ? "Pages" : "Parts"}
        </Button>
        <Button small variant="ghost" aria-label={`Remove ${source.name}`} onClick={onRemove}>Remove</Button>
      </div>
      {source.warnings.length > 0 && <div className="px-3 pb-2 text-xs text-amber-800">{source.warnings.map((w) => <p key={w}>{w}</p>)}</div>}
      {error && <p className="px-3 pb-2 text-xs text-red-700">{error}</p>}
      {open && (
        <div className="space-y-3 border-t border-slate-200 p-3">
          <Field
            label={source.realPages ? "Pages to examine" : "Parts to examine"}
            hint={source.realPages ? "Use the PDF viewer's page numbers, e.g. 12-30, 42. Leave empty for the whole document." : "This file has no pages, so it is divided into numbered parts. Leave empty for all of it."}
          >
            <input className={inputClass} placeholder={`All ${plural(source.pageCount, unit)}`} value={pageRange} aria-invalid={!!error} onChange={(e) => { onRange(e.target.value); setSections([]); }} />
          </Field>
          {source.sections.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Chapters or sections</legend>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {source.sections.map((s, i) => (
                  <li key={i}>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-0.5 size-4" checked={sections.includes(i)} onChange={() => toggleSection(i)} />
                      <span className="min-w-0 flex-1 break-words">{s.title}</span>
                      <span className="shrink-0 text-xs text-slate-500">{unit} {s.startPage}{s.endPage > s.startPage ? `–${s.endPage}` : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <Button small variant="secondary" onClick={onPreview}>Preview extracted text</Button>
        </div>
      )}
    </li>
  );
}

export function AttachmentList({ attachments }: { attachments: ReturnType<typeof useAttachments> }) {
  const { items, uploading, errors } = attachments;
  const [preview, setPreview] = useState<SourceRecord | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewError, setPreviewError] = useState("");

  async function openPreview({ source, pageRange }: Attachment) {
    setPreviewError("");
    try {
      const full = await api<SourceRecord>(`/api/sources/${source.id}`);
      let first = 1;
      try {
        first = parsePageRange(pageRange, full.pageCount)[0]!;
      } catch {}
      setPreviewPage(first);
      setPreview(full);
    } catch (e) {
      setPreviewError((e as Error).message);
    }
  }

  const unit = preview?.realPages ? "page" : "part";

  return (
    <>
      {items.length > 0 && (
        <ul className="space-y-2" aria-label="Attached study material">
          {items.map((item) => (
            <Item
              key={item.source.id}
              item={item}
              onRange={(range) => attachments.setRange(item.source.id, range)}
              onRemove={() => attachments.remove(item.source.id)}
              onPreview={() => void openPreview(item)}
            />
          ))}
        </ul>
      )}
      {uploading && (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
          <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
          <span className="min-w-0 break-all">Reading {uploading}…</span>
        </p>
      )}
      {errors.length > 0 && <Alert tone="error">{errors.map((e) => <p key={e} className="break-words">{e}</p>)}</Alert>}
      {previewError && <Alert tone="error">{previewError}</Alert>}
      <Dialog open={!!preview} onClose={() => setPreview(null)} title="Text the examiner will read" actions={<Button variant="secondary" onClick={() => setPreview(null)}>Close</Button>}>
        {preview && (
          <>
            <div className="mb-2 flex items-center gap-2">
              <Button small variant="secondary" aria-label={`Previous ${unit}`} disabled={previewPage <= 1} onClick={() => setPreviewPage(previewPage - 1)}>←</Button>
              <span>{unit} {previewPage} of {preview.pageCount}</span>
              <Button small variant="secondary" aria-label={`Next ${unit}`} disabled={previewPage >= preview.pageCount} onClick={() => setPreviewPage(previewPage + 1)}>→</Button>
            </div>
            <pre className="max-h-[50vh] overflow-auto rounded-lg bg-slate-50 p-3 font-sans text-sm whitespace-pre-wrap">{preview.pages[previewPage - 1]?.text || "(No readable text on this page.)"}</pre>
          </>
        )}
      </Dialog>
    </>
  );
}
