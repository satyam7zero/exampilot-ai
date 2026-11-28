import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Collection, Repository, Singleton } from "./repository";

const SAFE_ID = /^[a-zA-Z0-9_-]{1,80}$/;

/** One queue per file so that concurrent requests do not overwrite each other. */
const queues = new Map<string, Promise<unknown>>();
function locked<T>(key: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(task, task);
  queues.set(key, next.catch(() => undefined));
  return next;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof SyntaxError) {
      console.error(`Ignoring unreadable data file: ${file}`);
      return null;
    }
    throw error;
  }
}

/** Write to a temporary file first, then rename, so a crash cannot leave half a file. */
async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value), "utf8");
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(temp, file);
    } catch (error) {
      // Windows briefly refuses to replace a file that is being read or scanned.
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 6 || !["EPERM", "EACCES", "EBUSY"].includes(code ?? "")) {
        await rm(temp, { force: true });
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 40));
    }
  }
}

function collection<T extends { id: string }>(dir: string): Collection<T> {
  const fileFor = (id: string) => (SAFE_ID.test(id) ? path.join(dir, `${id}.json`) : null);
  return {
    async get(id) {
      const file = fileFor(id);
      return file ? readJson<T>(file) : null;
    },
    async list() {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
      const docs = await Promise.all(names.filter((n) => n.endsWith(".json")).map((n) => readJson<T>(path.join(dir, n))));
      return docs.filter((d) => d !== null) as T[];
    },
    async put(doc) {
      const file = fileFor(doc.id);
      if (!file) throw new Error("Invalid record id");
      await locked(file, () => writeJson(file, doc));
    },
    async update(id, change) {
      const file = fileFor(id);
      if (!file) return null;
      return locked(file, async () => {
        const current = await readJson<T>(file);
        if (!current) return null;
        const next = await change(current);
        await writeJson(file, next);
        return next;
      });
    },
    async delete(id) {
      const file = fileFor(id);
      if (!file) return false;
      return locked(file, async () => {
        if (!(await readJson(file))) return false;
        await rm(file, { force: true });
        return true;
      });
    },
    async clear() {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function singleton<T>(file: string): Singleton<T> {
  return {
    get: () => readJson<T>(file),
    put: (value) => locked(file, () => writeJson(file, value)),
    clear: () => locked(file, () => rm(file, { force: true })),
  };
}

export function createFileRepository(root: string): Repository {
  return {
    exams: collection(path.join(root, "exams")),
    sources: collection(path.join(root, "sources")),
    profile: singleton(path.join(root, "profile.json")),
    syllabus: singleton(path.join(root, "syllabus.json")),
  };
}
