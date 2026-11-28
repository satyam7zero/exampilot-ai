/** Profile and uploaded sources. */
import { randomUUID } from "node:crypto";
import { DEFAULT_PROFILE, MAX_UPLOAD_BYTES } from "@/lib/constants";
import type { Profile, SourceRecord, SourceSummary } from "@/lib/types";
import { AppError } from "./errors";
import { extractSource, isEmptyPage } from "./sources/extract";
import { repository } from "./storage";

export const getProfile = async (): Promise<Profile> => ({ ...DEFAULT_PROFILE, ...(await repository().profile.get()) });

export function summarizeSource({ pages, ...source }: SourceRecord): SourceSummary {
  return { ...source, emptyPages: pages.filter(isEmptyPage).map((p) => p.page) };
}

export async function addSource(fileName: string, bytes: Buffer): Promise<SourceSummary> {
  if (bytes.length > MAX_UPLOAD_BYTES) {
    throw new AppError("SOURCE_TOO_LARGE", `Files can be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Upload a chapter or unit instead.`, 413);
  }
  const name = fileName.replace(/[\u0000-\u001f"<>\\/]/g, "").trim().slice(0, 150) || "document";
  const extracted = await extractSource(name, bytes);
  const record: SourceRecord = {
    id: `src_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`,
    name,
    createdAt: new Date().toISOString(),
    ...extracted,
  };
  await repository().sources.put(record);
  return summarizeSource(record);
}
