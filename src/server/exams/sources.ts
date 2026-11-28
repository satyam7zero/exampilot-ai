import type { AttachedSource, ExamConfig } from "@/lib/types";
import { AppError } from "../errors";
import type { Chosen } from "../sources/select";
import { repository } from "../storage";

/** Attached documents, including those named the older single-document way. */
export function attachmentsOf(config: ExamConfig): AttachedSource[] {
  if (config.sources?.length) return config.sources;
  return config.sourceId ? [{ id: config.sourceId, pageRange: config.pageRange ?? "" }] : [];
}

/** Every attached document must have been processed and still exist. None is skipped silently. */
export async function loadSources(attached: AttachedSource[]): Promise<Chosen[]> {
  return Promise.all(
    attached.map(async ({ id, pageRange }) => {
      const source = await repository().sources.get(id);
      if (!source) {
        throw new AppError("SOURCE_REQUIRED", "An attached document is no longer available. Remove it and attach it again.");
      }
      return { source, pageRange };
    }),
  );
}
