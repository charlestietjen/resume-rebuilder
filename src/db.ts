import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ApplicationRecord,
  ApplicationStage,
  ExternalUrl,
  JobRecord,
  JobStatus,
  UpsertJobInput,
} from "./types.ts";

let dbInstance: DatabaseSync | null = null;

export function getDb(dbPath = resolve(Deno.cwd(), "data", "rebuilder.db")): DatabaseSync {
  if (dbInstance) return dbInstance;
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = WAL;");
  initSchema(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedupe_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      is_remote INTEGER NOT NULL DEFAULT 0,
      url TEXT NOT NULL DEFAULT '',
      external_urls TEXT NOT NULL DEFAULT '[]',
      sources TEXT NOT NULL DEFAULT '[]',
      primary_source TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      salary TEXT NOT NULL DEFAULT '',
      posted_at TEXT,
      fetched_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      match_score INTEGER NOT NULL DEFAULT 0,
      matched_keywords TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'new',
      applied_at TEXT,
      run_id TEXT,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_posted_at ON jobs(posted_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_match_score ON jobs(match_score DESC);

    CREATE TABLE IF NOT EXISTS job_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      tag TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(job_id, tag)
    );

    CREATE INDEX IF NOT EXISTS idx_job_tags_tag ON job_tags(tag);

    CREATE TABLE IF NOT EXISTS application_records (
      job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
      applied_at TEXT NOT NULL,
      applied_via TEXT NOT NULL DEFAULT '',
      warm_intro_sent INTEGER NOT NULL DEFAULT 0,
      warm_intro_to TEXT NOT NULL DEFAULT '',
      warm_intro_channel TEXT NOT NULL DEFAULT '',
      warm_intro_sent_at TEXT,
      reply_received INTEGER NOT NULL DEFAULT 0,
      reply_received_at TEXT,
      reply_summary TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'applied',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `);
}

export function normalizeCompany(company: string): string {
  return company
    .toLowerCase()
    .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|plc)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\((remote|hybrid|on-?site|toronto|canada|contract|full[- ]?time)[^)]*\)/gi, " ")
    .replace(/\s*[-–|]\s*(remote|toronto|canada|ontario).*$/i, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

export function buildDedupeKey(company: string, title: string): string {
  const c = normalizeCompany(company) || "unknown";
  const t = normalizeTitle(title) || "untitled";
  return `${c}|${t}`;
}

export function normalizeJobUrl(rawUrl?: string): string {
  if (!rawUrl) return "";
  try {
    const u = new URL(rawUrl.trim());
    const dropParams = [
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "fbclid",
      "gclid",
      "trk",
      "refId",
      "trackingId",
    ];
    for (const p of dropParams) {
      u.searchParams.delete(p);
    }
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function hydrateJobRow(db: DatabaseSync, row: Record<string, unknown>): JobRecord {
  const jobId = Number(row.id);
  const tagRows = db
    .prepare("SELECT tag FROM job_tags WHERE job_id = ? ORDER BY tag ASC")
    .all(jobId) as Array<{ tag: string }>;

  const appRow = db
    .prepare("SELECT * FROM application_records WHERE job_id = ?")
    .get(jobId) as Record<string, unknown> | undefined;

  const application: ApplicationRecord | null = appRow
    ? {
      jobId: Number(appRow.job_id),
      appliedAt: String(appRow.applied_at),
      appliedVia: String(appRow.applied_via ?? ""),
      warmIntroSent: Boolean(appRow.warm_intro_sent),
      warmIntroTo: String(appRow.warm_intro_to ?? ""),
      warmIntroChannel: String(appRow.warm_intro_channel ?? ""),
      warmIntroSentAt: appRow.warm_intro_sent_at ? String(appRow.warm_intro_sent_at) : null,
      replyReceived: Boolean(appRow.reply_received),
      replyReceivedAt: appRow.reply_received_at ? String(appRow.reply_received_at) : null,
      replySummary: String(appRow.reply_summary ?? ""),
      stage: String(appRow.stage ?? "applied") as ApplicationStage,
      notes: String(appRow.notes ?? ""),
      updatedAt: String(appRow.updated_at),
    }
    : null;

  return {
    id: jobId,
    dedupeKey: String(row.dedupe_key),
    title: String(row.title),
    company: String(row.company),
    location: String(row.location ?? ""),
    isRemote: Boolean(row.is_remote),
    url: String(row.url ?? ""),
    externalUrls: safeJsonParse<ExternalUrl[]>(row.external_urls, []),
    sources: safeJsonParse<string[]>(row.sources, []),
    primarySource: String(row.primary_source),
    description: String(row.description ?? ""),
    salary: String(row.salary ?? ""),
    postedAt: row.posted_at ? String(row.posted_at) : null,
    fetchedAt: String(row.fetched_at),
    updatedAt: String(row.updated_at),
    matchScore: Number(row.match_score ?? 0),
    matchedKeywords: safeJsonParse<string[]>(row.matched_keywords, []),
    status: String(row.status ?? "new") as JobStatus,
    appliedAt: row.applied_at ? String(row.applied_at) : null,
    runId: row.run_id ? String(row.run_id) : null,
    notes: String(row.notes ?? ""),
    tags: tagRows.map((t) => t.tag),
    application,
  };
}

function insertTagIgnore(db: DatabaseSync, jobId: number, tag: string): void {
  const cleaned = tag.trim().toLowerCase();
  if (!cleaned) return;
  db.prepare(
    "INSERT OR IGNORE INTO job_tags (job_id, tag, created_at) VALUES (?, ?, ?)",
  ).run(jobId, cleaned, new Date().toISOString());
}

function findExistingJobForMerge(
  db: DatabaseSync,
  dedupeKey: string,
  normUrl: string,
): Record<string, unknown> | undefined {
  if (normUrl) {
    const byUrl = db
      .prepare("SELECT * FROM jobs WHERE url = ? LIMIT 1")
      .get(normUrl) as Record<string, unknown> | undefined;
    if (byUrl) return byUrl;

    const allWithUrls = db
      .prepare("SELECT * FROM jobs WHERE external_urls LIKE ? LIMIT 1")
      .get(`%${normUrl}%`) as Record<string, unknown> | undefined;
    if (allWithUrls) return allWithUrls;
  }

  return db
    .prepare("SELECT * FROM jobs WHERE dedupe_key = ? LIMIT 1")
    .get(dedupeKey) as Record<string, unknown> | undefined;
}

export function upsertJob(input: UpsertJobInput): { job: JobRecord; merged: boolean } {
  const db = getDb();
  const now = new Date().toISOString();
  const source = input.source.trim().toLowerCase() || "manual";
  const normUrl = normalizeJobUrl(input.url);
  const dedupeKey = buildDedupeKey(input.company, input.title);

  const existing = findExistingJobForMerge(db, dedupeKey, normUrl);

  if (existing) {
    const existingId = Number(existing.id);
    const sources = Array.from(
      new Set([...safeJsonParse<string[]>(existing.sources, []), source]),
    );
    const extUrls = safeJsonParse<ExternalUrl[]>(existing.external_urls, []);
    if (
      normUrl &&
      !extUrls.some((e) => e.url === normUrl && e.source === source)
    ) {
      extUrls.push({ source, url: normUrl });
    }

    const existingDesc = String(existing.description ?? "");
    const incomingDesc = (input.description ?? "").trim();
    const mergedDesc = incomingDesc.length > existingDesc.length ? incomingDesc : existingDesc;

    const existingLoc = String(existing.location ?? "");
    const mergedLoc = existingLoc || (input.location ?? "").trim();
    const mergedRemote = Boolean(existing.is_remote) || Boolean(input.isRemote) ? 1 : 0;
    const mergedUrl = String(existing.url ?? "") || normUrl;
    const mergedSalary = String(existing.salary ?? "") || (input.salary ?? "").trim();
    const mergedPostedAt = existing.posted_at
      ? String(existing.posted_at)
      : (input.postedAt ?? null);

    const existingScore = Number(existing.match_score ?? 0);
    const mergedScore = Math.max(existingScore, input.matchScore ?? 0);
    const mergedKeywords = Array.from(
      new Set([
        ...safeJsonParse<string[]>(existing.matched_keywords, []),
        ...(input.matchedKeywords ?? []),
      ]),
    );

    db.prepare(`
      UPDATE jobs SET
        location = ?,
        is_remote = ?,
        url = ?,
        external_urls = ?,
        sources = ?,
        description = ?,
        salary = ?,
        posted_at = ?,
        updated_at = ?,
        match_score = ?,
        matched_keywords = ?
      WHERE id = ?
    `).run(
      mergedLoc,
      mergedRemote,
      mergedUrl,
      JSON.stringify(extUrls),
      JSON.stringify(sources),
      mergedDesc,
      mergedSalary,
      mergedPostedAt,
      now,
      mergedScore,
      JSON.stringify(mergedKeywords),
      existingId,
    );

    insertTagIgnore(db, existingId, `source:${source}`);
    for (const tag of input.tags ?? []) {
      insertTagIgnore(db, existingId, tag);
    }

    const updated = getJobById(existingId)!;
    return { job: updated, merged: true };
  }

  const extUrls: ExternalUrl[] = normUrl ? [{ source, url: normUrl }] : [];
  const sources = [source];
  const status: JobStatus = input.status ?? "new";

  const result = db.prepare(`
    INSERT INTO jobs (
      dedupe_key, title, company, location, is_remote, url,
      external_urls, sources, primary_source, description, salary,
      posted_at, fetched_at, updated_at, match_score, matched_keywords, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    dedupeKey,
    input.title.trim(),
    input.company.trim(),
    (input.location ?? "").trim(),
    input.isRemote ? 1 : 0,
    normUrl,
    JSON.stringify(extUrls),
    JSON.stringify(sources),
    source,
    (input.description ?? "").trim(),
    (input.salary ?? "").trim(),
    input.postedAt ?? null,
    now,
    now,
    input.matchScore ?? 0,
    JSON.stringify(input.matchedKeywords ?? []),
    status,
  );

  const newId = Number(result.lastInsertRowid);
  insertTagIgnore(db, newId, `source:${source}`);
  for (const tag of input.tags ?? []) {
    insertTagIgnore(db, newId, tag);
  }

  return { job: getJobById(newId)!, merged: false };
}

export function getJobById(id: number): JobRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM jobs WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return hydrateJobRow(db, row);
}

export interface ListJobsFilter {
  status?: string;
  source?: string;
  locationType?: string;
  tag?: string;
  search?: string;
  stage?: string;
  warmIntro?: string;
  reply?: string;
  sort?: string;
  limit?: number;
}

export function listJobs(filter: ListJobsFilter = {}): JobRecord[] {
  const db = getDb();
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filter.status && filter.status !== "all") {
    where.push("j.status = ?");
    params.push(filter.status);
  } else if (!filter.status) {
    where.push("j.status != 'archived'");
  }

  if (filter.source && filter.source !== "all") {
    where.push("j.sources LIKE ?");
    params.push(`%"${filter.source.toLowerCase()}"%`);
  }

  if (filter.locationType === "toronto") {
    where.push("LOWER(j.location) LIKE '%toronto%'");
  } else if (filter.locationType === "remote") {
    where.push("j.is_remote = 1");
  }

  if (filter.tag) {
    where.push("EXISTS (SELECT 1 FROM job_tags jt WHERE jt.job_id = j.id AND jt.tag = ?)");
    params.push(filter.tag.trim().toLowerCase());
  }

  if (filter.search) {
    const q = `%${filter.search.trim().toLowerCase()}%`;
    where.push(
      "(LOWER(j.title) LIKE ? OR LOWER(j.company) LIKE ? OR LOWER(j.description) LIKE ? OR LOWER(j.location) LIKE ?)",
    );
    params.push(q, q, q, q);
  }

  if (filter.stage && filter.stage !== "all") {
    where.push("a.stage = ?");
    params.push(filter.stage);
  }

  if (filter.warmIntro === "sent") {
    where.push("a.warm_intro_sent = 1");
  } else if (filter.warmIntro === "none") {
    where.push("(a.warm_intro_sent IS NULL OR a.warm_intro_sent = 0)");
  }

  if (filter.reply === "received") {
    where.push("a.reply_received = 1");
  } else if (filter.reply === "none") {
    where.push("(a.reply_received IS NULL OR a.reply_received = 0)");
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  let orderBy = "ORDER BY j.match_score DESC, COALESCE(j.posted_at, j.fetched_at) DESC";
  if (filter.sort === "newest") {
    orderBy = "ORDER BY COALESCE(j.posted_at, j.fetched_at) DESC, j.match_score DESC";
  } else if (filter.sort === "applied") {
    orderBy = "ORDER BY COALESCE(j.applied_at, j.updated_at) DESC";
  }

  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 500);
  const sql = `
    SELECT j.*
    FROM jobs j
    LEFT JOIN application_records a ON a.job_id = j.id
    ${whereSql}
    ${orderBy}
    LIMIT ?
  `;
  const rows = db.prepare(sql).all(...params, limit) as Array<Record<string, unknown>>;
  return rows.map((r) => hydrateJobRow(db, r));
}

export function updateJobStatus(jobId: number, status: JobStatus): JobRecord | null {
  const db = getDb();
  const existing = getJobById(jobId);
  if (!existing) return null;

  const now = new Date().toISOString();
  const appliedAt = status === "applied" ? (existing.appliedAt ?? now) : existing.appliedAt;
  db.prepare(
    "UPDATE jobs SET status = ?, applied_at = ?, updated_at = ? WHERE id = ?",
  ).run(status, appliedAt, now, jobId);

  if (status === "applied" && !existing.application) {
    upsertApplicationRecord(jobId, {
      appliedAt: appliedAt!,
      appliedVia: existing.primarySource,
    });
  }

  return getJobById(jobId);
}

export interface UpdateApplicationInput {
  appliedAt?: string;
  appliedVia?: string;
  warmIntroSent?: boolean;
  warmIntroTo?: string;
  warmIntroChannel?: string;
  warmIntroSentAt?: string | null;
  replyReceived?: boolean;
  replyReceivedAt?: string | null;
  replySummary?: string;
  stage?: ApplicationStage;
  notes?: string;
}

export function upsertApplicationRecord(
  jobId: number,
  input: UpdateApplicationInput,
): JobRecord | null {
  const db = getDb();
  const job = getJobById(jobId);
  if (!job) return null;

  const now = new Date().toISOString();
  const prev = job.application;

  const appliedAt = input.appliedAt ?? prev?.appliedAt ?? job.appliedAt ?? now;
  const appliedVia = input.appliedVia ?? prev?.appliedVia ?? job.primarySource;
  const warmIntroSent = input.warmIntroSent ?? prev?.warmIntroSent ?? false;
  const warmIntroTo = input.warmIntroTo ?? prev?.warmIntroTo ?? "";
  const warmIntroChannel = input.warmIntroChannel ?? prev?.warmIntroChannel ?? "";
  const warmIntroSentAt = warmIntroSent
    ? (input.warmIntroSentAt ?? prev?.warmIntroSentAt ?? now)
    : null;
  const replyReceived = input.replyReceived ?? prev?.replyReceived ?? false;
  const replyReceivedAt = replyReceived
    ? (input.replyReceivedAt ?? prev?.replyReceivedAt ?? now)
    : null;
  const replySummary = input.replySummary ?? prev?.replySummary ?? "";
  const stage: ApplicationStage = input.stage ?? prev?.stage ?? "applied";
  const notes = input.notes ?? prev?.notes ?? "";

  db.prepare("UPDATE jobs SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?")
    .run(appliedAt, now, jobId);

  db.prepare(`
    INSERT INTO application_records (
      job_id, applied_at, applied_via, warm_intro_sent, warm_intro_to,
      warm_intro_channel, warm_intro_sent_at, reply_received, reply_received_at,
      reply_summary, stage, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET
      applied_at = excluded.applied_at,
      applied_via = excluded.applied_via,
      warm_intro_sent = excluded.warm_intro_sent,
      warm_intro_to = excluded.warm_intro_to,
      warm_intro_channel = excluded.warm_intro_channel,
      warm_intro_sent_at = excluded.warm_intro_sent_at,
      reply_received = excluded.reply_received,
      reply_received_at = excluded.reply_received_at,
      reply_summary = excluded.reply_summary,
      stage = excluded.stage,
      notes = excluded.notes,
      updated_at = excluded.updated_at
  `).run(
    jobId,
    appliedAt,
    appliedVia,
    warmIntroSent ? 1 : 0,
    warmIntroTo,
    warmIntroChannel,
    warmIntroSentAt,
    replyReceived ? 1 : 0,
    replyReceivedAt,
    replySummary,
    stage,
    notes,
    now,
  );

  // Sync structured status tags cleanly
  db.prepare("DELETE FROM job_tags WHERE job_id = ? AND (tag LIKE 'channel:%' OR tag LIKE 'stage:%')")
    .run(jobId);

  if (warmIntroSent) {
    insertTagIgnore(db, jobId, "warm-intro:sent");
  } else {
    db.prepare("DELETE FROM job_tags WHERE job_id = ? AND tag = 'warm-intro:sent'").run(jobId);
  }

  if (warmIntroSent && warmIntroChannel.trim()) {
    const channelSlug = warmIntroChannel.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
    insertTagIgnore(db, jobId, `channel:${channelSlug}`);
  }

  if (replyReceived) {
    insertTagIgnore(db, jobId, "reply:received");
  } else {
    db.prepare("DELETE FROM job_tags WHERE job_id = ? AND tag = 'reply:received'").run(jobId);
  }

  insertTagIgnore(db, jobId, `stage:${stage}`);

  return getJobById(jobId);
}

export function addJobTag(jobId: number, tag: string): JobRecord | null {
  const db = getDb();
  if (!getJobById(jobId)) return null;
  insertTagIgnore(db, jobId, tag);
  return getJobById(jobId);
}

export function removeJobTag(jobId: number, tag: string): JobRecord | null {
  const db = getDb();
  if (!getJobById(jobId)) return null;
  db.prepare("DELETE FROM job_tags WHERE job_id = ? AND tag = ?")
    .run(jobId, tag.trim().toLowerCase());
  return getJobById(jobId);
}

export function linkJobRun(jobId: number, runId: string): void {
  const db = getDb();
  db.prepare("UPDATE jobs SET run_id = ?, updated_at = ? WHERE id = ?")
    .run(runId, new Date().toISOString(), jobId);
}

export function listAllTags(): string[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT DISTINCT tag FROM job_tags ORDER BY tag ASC")
    .all() as Array<{ tag: string }>;
  return rows.map((r) => r.tag);
}

export function getApplicationStats(): {
  totalApplied: number;
  warmIntrosSent: number;
  repliesReceived: number;
  interviews: number;
} {
  const db = getDb();
  const row = db.prepare(`
    SELECT
      COUNT(*) AS totalApplied,
      COALESCE(SUM(CASE WHEN warm_intro_sent = 1 THEN 1 ELSE 0 END), 0) AS warmIntrosSent,
      COALESCE(SUM(CASE WHEN reply_received = 1 THEN 1 ELSE 0 END), 0) AS repliesReceived,
      COALESCE(SUM(CASE WHEN stage IN ('interview', 'offer') THEN 1 ELSE 0 END), 0) AS interviews
    FROM application_records
  `).get() as Record<string, number>;

  return {
    totalApplied: Number(row.totalApplied ?? 0),
    warmIntrosSent: Number(row.warmIntrosSent ?? 0),
    repliesReceived: Number(row.repliesReceived ?? 0),
    interviews: Number(row.interviews ?? 0),
  };
}
