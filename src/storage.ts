import { join, resolve } from "node:path";
import type { RunMetadata } from "./types.ts";

export function slugify(input: string, fallback = "unknown"): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug.length > 0 ? slug : fallback;
}

export function formatDatePrefix(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Creates a unique directory under outputsRoot: <YYYY-MM-DD>_<company>-<role>
 */
export async function createRunDirectory(
  outputsRoot: string,
  company: string,
  role: string,
): Promise<{ id: string; dirPath: string }> {
  await Deno.mkdir(outputsRoot, { recursive: true });
  const baseName = `${formatDatePrefix()}_${slugify(company, "company")}-${slugify(role, "role")}`;

  let candidate = baseName;
  let suffix = 2;
  while (true) {
    const fullPath = resolve(outputsRoot, candidate);
    try {
      await Deno.stat(fullPath);
      candidate = `${baseName}-${suffix}`;
      suffix += 1;
    } catch (err) {
      if (err instanceof Deno.errors.NotFound) {
        await Deno.mkdir(fullPath, { recursive: true });
        return { id: candidate, dirPath: fullPath };
      }
      throw err;
    }
  }
}

/**
 * Lists all runs in outputsRoot sorted newest-first.
 */
export async function listRuns(outputsRoot: string): Promise<RunMetadata[]> {
  try {
    await Deno.stat(outputsRoot);
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) {
      return [];
    }
    throw err;
  }

  const runs: RunMetadata[] = [];
  for await (const entry of Deno.readDir(outputsRoot)) {
    if (!entry.isDirectory) continue;
    const metaPath = join(outputsRoot, entry.name, "metadata.json");
    try {
      const raw = await Deno.readTextFile(metaPath);
      const parsed = JSON.parse(raw) as RunMetadata;
      runs.push(parsed);
    } catch {
      // Skip folders without valid metadata.json
    }
  }

  runs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return runs;
}

/**
 * Loads details for a single run by ID.
 */
export async function loadRunDetails(outputsRoot: string, id: string): Promise<{
  metadata: RunMetadata;
  coverLetter: string;
  jobDescription: string;
  hasPdf: boolean;
  hasTex: boolean;
}> {
  if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
    throw new Error("Invalid run ID.");
  }

  const runDir = resolve(outputsRoot, id);
  const metaRaw = await Deno.readTextFile(join(runDir, "metadata.json"));
  const metadata = JSON.parse(metaRaw) as RunMetadata;

  const coverLetter = await Deno.readTextFile(join(runDir, "cover_letter.txt")).catch(() => "");
  const jobDescription = await Deno.readTextFile(join(runDir, "job_description.txt")).catch(() => "");

  const hasPdf = await Deno.stat(join(runDir, "resume.pdf")).then(() => true).catch(() => false);
  const hasTex = await Deno.stat(join(runDir, "resume.tex")).then(() => true).catch(() => false);

  return { metadata, coverLetter, jobDescription, hasPdf, hasTex };
}
