import { join, resolve } from "node:path";
import {
  addJobTag,
  getApplicationStats,
  getDb,
  getJobById,
  linkJobRun,
  listAllTags,
  listJobs,
  removeJobTag,
  updateJobStatus,
  upsertApplicationRecord,
  upsertJob,
} from "./db.ts";
import { generateTailoredPackage } from "./gemini.ts";
import { compileLatex, renderResumeTex } from "./latex.ts";
import { aggregatePortals, parseBookmarkletJob } from "./portals.ts";
import { createRunDirectory, listRuns, loadRunDetails } from "./storage.ts";
import type { GenerateRequest, JobStatus, RunMetadata } from "./types.ts";

const ROOT_DIR = Deno.cwd();
const PROFILE_PATH = resolve(ROOT_DIR, "profile", "master-profile.md");
const OUTPUTS_DIR = resolve(ROOT_DIR, "outputs");
const TECTONIC_PATH = resolve(ROOT_DIR, "latex", "tectonic.exe");
const PUBLIC_DIR = resolve(ROOT_DIR, "public");

async function loadDotEnv(): Promise<void> {
  try {
    const raw = await Deno.readTextFile(resolve(ROOT_DIR, ".env"));
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!Deno.env.get(key)) {
        Deno.env.set(key, val);
      }
    }
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) {
      console.warn("Warning: failed to read .env:", err);
    }
  }
}

await loadDotEnv();

const PORT = Number.parseInt(Deno.env.get("PORT") ?? "8000", 10);
const DEFAULT_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3-flash-preview";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function serveStaticFile(filePath: string, contentType: string): Promise<Response> {
  try {
    const bytes = await Deno.readFile(filePath);
    return new Response(bytes, {
      status: 200,
      headers: { "Content-Type": contentType },
    });
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) {
      return new Response("Not Found", { status: 404 });
    }
    throw err;
  }
}

async function handleGenerate(req: Request): Promise<Response> {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    return jsonResponse(
      { error: "GEMINI_API_KEY is not configured. Add it to .env and restart the server." },
      400,
    );
  }

  let body: GenerateRequest;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  if (!body.jobDescription || body.jobDescription.trim().length < 20) {
    return jsonResponse(
      { error: "Please paste a job description (at least 20 characters)." },
      400,
    );
  }

  const masterProfile = await Deno.readTextFile(PROFILE_PATH);
  const model = Deno.env.get("GEMINI_MODEL") ?? DEFAULT_MODEL;

  const tailored = await generateTailoredPackage(body, masterProfile, apiKey, model);

  const { id, dirPath } = await createRunDirectory(
    OUTPUTS_DIR,
    tailored.company,
    tailored.role,
  );

  const jdContent = [
    body.jobDescription.trim(),
    ...(body.notes && body.notes.trim().length > 0
      ? ["", "---", "USER NOTES:", body.notes.trim()]
      : []),
    "",
  ].join("\n");

  const texContent = renderResumeTex(tailored);
  const coverLetterContent = tailored.coverLetter.trim() + "\n";

  await Deno.writeTextFile(join(dirPath, "job_description.txt"), jdContent);
  await Deno.writeTextFile(join(dirPath, "cover_letter.txt"), coverLetterContent);
  await Deno.writeTextFile(join(dirPath, "resume.tex"), texContent);

  const { pageCount, warnings } = await compileLatex(
    "resume.tex",
    dirPath,
    TECTONIC_PATH,
  );

  const metadata: RunMetadata = {
    id,
    createdAt: new Date().toISOString(),
    company: tailored.company,
    role: tailored.role,
    model,
    pageCount,
    warnings,
  };

  await Deno.writeTextFile(
    join(dirPath, "metadata.json"),
    JSON.stringify(metadata, null, 2) + "\n",
  );

  if (typeof body.jobId === "number" && Number.isFinite(body.jobId)) {
    linkJobRun(body.jobId, id);
  }

  return jsonResponse({
    metadata,
    coverLetter: coverLetterContent,
    jobDescription: jdContent,
    hasPdf: true,
    hasTex: true,
  });
}

async function router(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;

  try {
    if (req.method === "GET" && pathname === "/") {
      return await serveStaticFile(join(PUBLIC_DIR, "index.html"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && pathname === "/styles.css") {
      return await serveStaticFile(join(PUBLIC_DIR, "styles.css"), "text/css; charset=utf-8");
    }
    if (req.method === "GET" && pathname === "/app.js") {
      return await serveStaticFile(join(PUBLIC_DIR, "app.js"), "application/javascript; charset=utf-8");
    }

    if (req.method === "GET" && pathname === "/api/health") {
      const apiKey = Deno.env.get("GEMINI_API_KEY");
      return jsonResponse({
        ok: true,
        hasApiKey: Boolean(apiKey && apiKey !== "your_gemini_api_key_here"),
        model: Deno.env.get("GEMINI_MODEL") ?? DEFAULT_MODEL,
      });
    }

    if (req.method === "GET" && pathname === "/api/runs") {
      const runs = await listRuns(OUTPUTS_DIR);
      return jsonResponse({ runs });
    }

    if (req.method === "POST" && pathname === "/api/generate") {
      return await handleGenerate(req);
    }

    const runFileMatch = pathname.match(
      /^\/api\/runs\/([a-zA-Z0-9._-]+)\/(resume\.pdf|resume\.tex|cover_letter\.txt)$/,
    );
    if (req.method === "GET" && runFileMatch) {
      const [, id, fileName] = runFileMatch;
      const filePath = resolve(OUTPUTS_DIR, id, fileName);
      const contentType = fileName.endsWith(".pdf")
        ? "application/pdf"
        : "text/plain; charset=utf-8";
      return await serveStaticFile(filePath, contentType);
    }

    const runDetailMatch = pathname.match(/^\/api\/runs\/([a-zA-Z0-9._-]+)$/);
    if (req.method === "GET" && runDetailMatch) {
      const details = await loadRunDetails(OUTPUTS_DIR, runDetailMatch[1]);
      return jsonResponse(details);
    }

    if (req.method === "GET" && pathname === "/api/jobs") {
      const jobs = listJobs({
        status: url.searchParams.get("status") ?? undefined,
        source: url.searchParams.get("source") ?? undefined,
        locationType: url.searchParams.get("locationType") ?? undefined,
        tag: url.searchParams.get("tag") ?? undefined,
        search: url.searchParams.get("search") ?? undefined,
        stage: url.searchParams.get("stage") ?? undefined,
        warmIntro: url.searchParams.get("warmIntro") ?? undefined,
        reply: url.searchParams.get("reply") ?? undefined,
        sort: url.searchParams.get("sort") ?? undefined,
      });
      return jsonResponse({
        jobs,
        stats: getApplicationStats(),
        tags: listAllTags(),
      });
    }

    if (req.method === "POST" && pathname === "/api/jobs/fetch") {
      let body: { keywords?: string[] } = {};
      try {
        body = await req.json();
      } catch {
        // Optional body
      }
      const summary = await aggregatePortals(body.keywords);
      return jsonResponse(summary);
    }

    if (req.method === "POST" && pathname === "/api/jobs/import") {
      const body = await req.json();
      const input = parseBookmarkletJob(body);
      const { job, merged } = upsertJob(input);
      return jsonResponse({ job, merged });
    }

    const jobDetailMatch = pathname.match(/^\/api\/jobs\/(\d+)$/);
    if (req.method === "GET" && jobDetailMatch) {
      const job = getJobById(Number(jobDetailMatch[1]));
      if (!job) return jsonResponse({ error: "Job not found" }, 404);
      return jsonResponse({ job });
    }

    const jobStatusMatch = pathname.match(/^\/api\/jobs\/(\d+)\/status$/);
    if (req.method === "PATCH" && jobStatusMatch) {
      const body = (await req.json()) as { status?: JobStatus };
      if (!body.status || !["new", "saved", "applied", "archived"].includes(body.status)) {
        return jsonResponse({ error: "Invalid status" }, 400);
      }
      const job = updateJobStatus(Number(jobStatusMatch[1]), body.status);
      if (!job) return jsonResponse({ error: "Job not found" }, 404);
      return jsonResponse({ job });
    }

    const jobAppMatch = pathname.match(/^\/api\/jobs\/(\d+)\/application$/);
    if (req.method === "PUT" && jobAppMatch) {
      const body = await req.json();
      const job = upsertApplicationRecord(Number(jobAppMatch[1]), body);
      if (!job) return jsonResponse({ error: "Job not found" }, 404);
      return jsonResponse({ job });
    }

    const jobTagsMatch = pathname.match(/^\/api\/jobs\/(\d+)\/tags$/);
    if (req.method === "POST" && jobTagsMatch) {
      const body = (await req.json()) as { tag?: string };
      if (!body.tag || !body.tag.trim()) {
        return jsonResponse({ error: "Tag is required" }, 400);
      }
      const job = addJobTag(Number(jobTagsMatch[1]), body.tag);
      if (!job) return jsonResponse({ error: "Job not found" }, 404);
      return jsonResponse({ job });
    }

    const jobTagDeleteMatch = pathname.match(/^\/api\/jobs\/(\d+)\/tags\/(.+)$/);
    if (req.method === "DELETE" && jobTagDeleteMatch) {
      const jobId = Number(jobTagDeleteMatch[1]);
      const tag = decodeURIComponent(jobTagDeleteMatch[2]);
      const job = removeJobTag(jobId, tag);
      if (!job) return jsonResponse({ error: "Job not found" }, 404);
      return jsonResponse({ job });
    }

    return new Response("Not Found", { status: 404 });
  } catch (err) {
    console.error("Request error:", err);
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: message }, 500);
  }
}

getDb();
console.log(`Resume Rebuilder running at http://localhost:${PORT}`);
Deno.serve({ port: PORT }, router);
