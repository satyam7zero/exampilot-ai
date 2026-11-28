/**
 * Storage abstraction. The app only talks to these interfaces, so the file
 * implementation can later be replaced by a database without other changes.
 */
import type { ExamRecord, Profile, SourceRecord, Syllabus } from "@/lib/types";

export interface Collection<T extends { id: string }> {
  get(id: string): Promise<T | null>;
  list(): Promise<T[]>;
  put(doc: T): Promise<void>;
  /** Read-modify-write that cannot interleave with another update of the same record. */
  update(id: string, change: (doc: T) => T | Promise<T>): Promise<T | null>;
  delete(id: string): Promise<boolean>;
  clear(): Promise<void>;
}

export interface Singleton<T> {
  get(): Promise<T | null>;
  put(value: T): Promise<void>;
  clear(): Promise<void>;
}

export interface Repository {
  exams: Collection<ExamRecord>;
  sources: Collection<SourceRecord>;
  profile: Singleton<Profile>;
  syllabus: Singleton<Syllabus>;
}
