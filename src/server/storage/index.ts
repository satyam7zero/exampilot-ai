import path from "node:path";
import { createFileRepository } from "./file-repository";
import type { Repository } from "./repository";

let cached: { dir: string; repo: Repository } | null = null;

export function repository(): Repository {
  const dir = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "data");
  if (cached?.dir !== dir) cached = { dir, repo: createFileRepository(dir) };
  return cached.repo;
}
