import { upsertJob } from "./db.ts";
import type { FetchJobsSummary, PortalSourceStats, UpsertJobInput } from "./types.ts";

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;

export const DEFAULT_ROLE_KEYWORDS = [
  "software engineer",
  "software developer",
  "full stack",
  "fullstack",
  "full-stack",
  "backend",
  "front end",
  "frontend",
  "ai engineer",
  "voice ai",
  "solutions engineer",
  "support engineer",
  "technical support",
  "web developer",
];

export const DEFAULT_TECH_KEYWORDS = [
  "typescript",
  "javascript",
  "deno",
  "node.js",
  "nodejs",
  "react",
  "solidjs",
  "python",
  "flutter",
  "dart",
  "temporal",
  "sqlite",
  "postgresql",
  "firebase",
  "gemini",
  "llm",
  "voice",
  "telephony",
  "elevenlabs",
  "deepgram",
  "cartesia",
  "azure",
  "gcp",
  "docker",
  "godot",
  "rest api",
  "crm",
  "highlevel",
];

const INCLUSIVE_LOCATION_RE =
  /\b(toronto|ontario|canada|north america|anywhere|worldwide|global|est|edt|americas)\b/i;

const EXCLUSIVE_LOCATION_RE =
  /\b(us only|usa only|u\.s\. only|united states only|uk only|united kingdom|eu only|europe only|emea|apac|latam|australia|india|germany|france|brazil|philippines|mexico|spain|poland|singapore|netherlands|argentina|colombia|nigeria|pakistan)\b/i;

export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseDateIso(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const str = String(raw).trim();
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    const ms = num < 1e12 ? num * 1000 : num;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function isFreshWithin3Days(postedAtIso: string | null, nowMs: number): boolean {
  if (!postedAtIso) return false;
  const ts = Date.parse(postedAtIso);
  if (Number.isNaN(ts)) return false;
  return ts >= nowMs - THREE_DAYS_MS && ts <= nowMs + 24 * 60 * 60 * 1000;
}

export function isTorontoOrRemoteEligible(
  location: string,
  title: string,
  portalIsRemote: boolean,
): { eligible: boolean; isRemote: boolean } {
  const loc = location.trim();
  const combined = `${loc} ${title}`.trim();
  const mentionsToronto = /\btoronto\b/i.test(combined);
  const mentionsRemote = portalIsRemote || /\bremote\b/i.test(combined);

  if (mentionsToronto) {
    return { eligible: true, isRemote: mentionsRemote };
  }

  if (INCLUSIVE_LOCATION_RE.test(loc)) {
    return { eligible: true, isRemote: mentionsRemote };
  }

  if (EXCLUSIVE_LOCATION_RE.test(loc)) {
    return { eligible: false, isRemote: mentionsRemote };
  }

  if (portalIsRemote && (!loc || /\bremote\b/i.test(loc))) {
    return { eligible: true, isRemote: true };
  }

  return { eligible: false, isRemote: mentionsRemote };
}

export function scoreCareerMatch(
  title: string,
  description: string,
  tags: string[] = [],
  customKeywords?: string[],
): { score: number; matched: string[] } {
  const titleLower = title.toLowerCase();
  const tagsLower = tags.join(" ").toLowerCase();
  const bodyLower = `${titleLower} ${tagsLower} ${description.toLowerCase()}`;

  const matched = new Set<string>();
  let score = 0;

  const roleList = customKeywords && customKeywords.length > 0
    ? customKeywords
    : DEFAULT_ROLE_KEYWORDS;
  const techList = customKeywords && customKeywords.length > 0
    ? []
    : DEFAULT_TECH_KEYWORDS;

  for (const kw of roleList) {
    const k = kw.toLowerCase().trim();
    if (!k) continue;
    if (titleLower.includes(k)) {
      score += 4;
      matched.add(kw);
    } else if (tagsLower.includes(k)) {
      score += 2;
      matched.add(kw);
    } else if (bodyLower.includes(k)) {
      score += 1;
      matched.add(kw);
    }
  }

  for (const kw of techList) {
    const k = kw.toLowerCase().trim();
    if (!k) continue;
    if (titleLower.includes(k)) {
      score += 3;
      matched.add(kw);
    } else if (tagsLower.includes(k)) {
      score += 2;
      matched.add(kw);
    } else if (bodyLower.includes(k)) {
      score += 1;
      matched.add(kw);
    }
  }

  return { score, matched: Array.from(matched).slice(0, 12) };
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": "ResumeRebuilder/1.0 (local job aggregator)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return await res.json();
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "ResumeRebuilder/1.0 (local job aggregator)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return await res.text();
}

interface RawPortalJob {
  title: string;
  company: string;
  location: string;
  portalIsRemote: boolean;
  url: string;
  source: string;
  description: string;
  salary?: string;
  postedAt: string | null;
  tags?: string[];
}

async function fetchRemotive(): Promise<RawPortalJob[]> {
  const data = (await fetchJson(
    "https://remotive.com/api/remote-jobs?category=software-dev&limit=100",
  )) as { jobs?: Array<Record<string, unknown>> };
  const jobs = data.jobs ?? [];
  return jobs.map((j) => ({
    title: String(j.title ?? "").trim(),
    company: String(j.company_name ?? "").trim(),
    location: String(j.candidate_required_location ?? "Remote").trim(),
    portalIsRemote: true,
    url: String(j.url ?? "").trim(),
    source: "remotive",
    description: stripHtmlToText(String(j.description ?? "")),
    salary: String(j.salary ?? "").trim(),
    postedAt: parseDateIso(j.publication_date),
    tags: Array.isArray(j.tags) ? j.tags.map(String) : [],
  }));
}

async function fetchRemoteOk(): Promise<RawPortalJob[]> {
  const data = (await fetchJson("https://remoteok.com/api")) as Array<Record<string, unknown>>;
  if (!Array.isArray(data)) return [];
  return data
    .filter((item) => item && typeof item === "object" && "position" in item)
    .slice(0, 120)
    .map((j) => {
      const salMin = Number(j.salary_min ?? 0);
      const salMax = Number(j.salary_max ?? 0);
      const salary = salMin > 0 || salMax > 0
        ? `$${salMin || "?"}–$${salMax || "?"}`
        : "";
      return {
        title: String(j.position ?? "").trim(),
        company: String(j.company ?? "").trim(),
        location: String(j.location ?? "Remote").trim() || "Remote",
        portalIsRemote: true,
        url: String(j.url ?? j.apply_url ?? "").trim(),
        source: "remoteok",
        description: stripHtmlToText(String(j.description ?? "")),
        salary,
        postedAt: parseDateIso(j.date ?? j.epoch),
        tags: Array.isArray(j.tags) ? j.tags.map(String) : [],
      };
    });
}

async function fetchJobicy(): Promise<RawPortalJob[]> {
  const [canadaRes, generalRes] = await Promise.all([
    fetchJson("https://jobicy.com/api/v2/remote-jobs?count=50&geo=canada") as Promise<{
      jobs?: Array<Record<string, unknown>>;
    }>,
    fetchJson("https://jobicy.com/api/v2/remote-jobs?count=50") as Promise<{
      jobs?: Array<Record<string, unknown>>;
    }>,
  ]);

  const combined = [...(canadaRes.jobs ?? []), ...(generalRes.jobs ?? [])];
  const seen = new Set<string>();
  const out: RawPortalJob[] = [];

  for (const j of combined) {
    const url = String(j.url ?? "").trim();
    if (url && seen.has(url)) continue;
    if (url) seen.add(url);

    out.push({
      title: String(j.jobTitle ?? "").trim(),
      company: String(j.companyName ?? "").trim(),
      location: String(j.jobGeo ?? "Remote").trim() || "Remote",
      portalIsRemote: true,
      url,
      source: "jobicy",
      description: stripHtmlToText(String(j.jobDescription ?? j.jobExcerpt ?? "")),
      postedAt: parseDateIso(j.pubDate),
      tags: Array.isArray(j.jobIndustry) ? j.jobIndustry.map(String) : [],
    });
  }
  return out;
}

async function fetchHimalayas(): Promise<RawPortalJob[]> {
  const data = (await fetchJson("https://himalayas.app/jobs/api?limit=100")) as {
    jobs?: Array<Record<string, unknown>>;
  };
  const jobs = data.jobs ?? [];
  return jobs.map((j) => {
    const locs = Array.isArray(j.locationRestrictions)
      ? j.locationRestrictions.map(String).filter(Boolean)
      : [];
    const minSal = Number(j.minSalary ?? 0);
    const maxSal = Number(j.maxSalary ?? 0);
    const curr = String(j.currency ?? "");
    const salary = minSal > 0 || maxSal > 0
      ? `${curr ? curr + " " : ""}${minSal || "?"}–${maxSal || "?"}`
      : "";
    return {
      title: String(j.title ?? "").trim(),
      company: String(j.companyName ?? "").trim(),
      location: locs.length > 0 ? locs.join(", ") : "Remote",
      portalIsRemote: true,
      url: String(j.applicationLink ?? j.guid ?? "").trim(),
      source: "himalayas",
      description: stripHtmlToText(String(j.description ?? j.excerpt ?? "")),
      salary,
      postedAt: parseDateIso(j.pubDate),
      tags: Array.isArray(j.categories) ? j.categories.map(String) : [],
    };
  });
}

async function fetchWorkingNomads(): Promise<RawPortalJob[]> {
  const data = (await fetchJson(
    "https://www.workingnomads.com/api/exposed_jobs/",
  )) as Array<Record<string, unknown>>;
  if (!Array.isArray(data)) return [];
  return data.slice(0, 120).map((j) => ({
    title: String(j.title ?? "").trim(),
    company: String(j.company_name ?? "").trim(),
    location: String(j.location ?? "Remote").trim() || "Remote",
    portalIsRemote: true,
    url: String(j.url ?? "").trim(),
    source: "workingnomads",
    description: stripHtmlToText(String(j.description ?? "")),
    postedAt: parseDateIso(j.pub_date),
    tags: typeof j.tags === "string"
      ? j.tags.split(",").map((s) => s.trim()).filter(Boolean)
      : [],
  }));
}

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  if (!m) return "";
  return m[1]
    .replace(/^<!\[CDATA\[/, "")
    .replace(/\]\]>$/, "")
    .trim();
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

async function fetchWeWorkRemotely(): Promise<RawPortalJob[]> {
  const xml = await fetchText("https://weworkremotely.com/categories/remote-programming-jobs.rss");
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  return items.slice(0, 100).map((item) => {
    const rawTitle = decodeXmlEntities(extractXmlTag(item, "title"));
    const colonIdx = rawTitle.indexOf(":");
    const company = colonIdx > 0 ? rawTitle.slice(0, colonIdx).trim() : "Unknown";
    const title = colonIdx > 0 ? rawTitle.slice(colonIdx + 1).trim() : rawTitle;
    const region = decodeXmlEntities(extractXmlTag(item, "region")) || "Remote";
    const category = decodeXmlEntities(extractXmlTag(item, "category"));
    const link = extractXmlTag(item, "link") || extractXmlTag(item, "guid");
    const pubDate = extractXmlTag(item, "pubDate");
    const descHtml = decodeXmlEntities(extractXmlTag(item, "description"));

    return {
      title,
      company,
      location: region,
      portalIsRemote: true,
      url: link,
      source: "weworkremotely",
      description: stripHtmlToText(descHtml),
      postedAt: parseDateIso(pubDate),
      tags: category ? [category] : [],
    };
  });
}

async function fetchAdzunaIfConfigured(): Promise<RawPortalJob[] | null> {
  const appId = Deno.env.get("ADZUNA_APP_ID");
  const appKey = Deno.env.get("ADZUNA_APP_KEY");
  if (!appId || !appKey) return null;

  const url =
    `https://api.adzuna.com/v1/api/jobs/ca/search/1?app_id=${encodeURIComponent(appId)}` +
    `&app_key=${encodeURIComponent(appKey)}&results_per_page=50&where=Toronto&max_days_old=3` +
    `&what=software+developer`;
  const data = (await fetchJson(url)) as { results?: Array<Record<string, unknown>> };
  const results = data.results ?? [];
  return results.map((j) => {
    const compObj = j.company as Record<string, unknown> | undefined;
    const locObj = j.location as Record<string, unknown> | undefined;
    return {
      title: String(j.title ?? "").trim(),
      company: String(compObj?.display_name ?? "Unknown").trim(),
      location: String(locObj?.display_name ?? "Toronto, ON").trim(),
      portalIsRemote: /\bremote\b/i.test(String(j.title ?? "")),
      url: String(j.redirect_url ?? "").trim(),
      source: "adzuna",
      description: stripHtmlToText(String(j.description ?? "")),
      postedAt: parseDateIso(j.created),
      tags: [],
    };
  });
}

export async function aggregatePortals(customKeywords?: string[]): Promise<FetchJobsSummary> {
  const nowMs = Date.now();
  const fetchedAt = new Date(nowMs).toISOString();

  const portalTasks: Array<{ name: string; run: () => Promise<RawPortalJob[] | null> }> = [
    { name: "remotive", run: fetchRemotive },
    { name: "remoteok", run: fetchRemoteOk },
    { name: "jobicy", run: fetchJobicy },
    { name: "himalayas", run: fetchHimalayas },
    { name: "workingnomads", run: fetchWorkingNomads },
    { name: "weworkremotely", run: fetchWeWorkRemotely },
    { name: "adzuna", run: fetchAdzunaIfConfigured },
  ];

  const settled = await Promise.allSettled(
    portalTasks.map(async (p) => ({ name: p.name, jobs: await p.run() })),
  );

  const sources: PortalSourceStats[] = [];
  let totalInserted = 0;
  let totalMerged = 0;

  for (let i = 0; i < settled.length; i++) {
    const taskName = portalTasks[i].name;
    const res = settled[i];
    if (res.status === "rejected") {
      sources.push({
        source: taskName,
        fetched: 0,
        relevant: 0,
        inserted: 0,
        merged: 0,
        error: res.reason instanceof Error ? res.reason.message : String(res.reason),
      });
      continue;
    }

    const rawJobs = res.value.jobs;
    if (rawJobs === null) {
      // Optional portal not configured (e.g. Adzuna without keys)
      continue;
    }

    let relevant = 0;
    let inserted = 0;
    let merged = 0;

    for (const raw of rawJobs) {
      if (!raw.title || !raw.company) continue;
      if (!isFreshWithin3Days(raw.postedAt, nowMs)) continue;

      const locCheck = isTorontoOrRemoteEligible(
        raw.location,
        raw.title,
        raw.portalIsRemote,
      );
      if (!locCheck.eligible) continue;

      const { score, matched } = scoreCareerMatch(
        raw.title,
        raw.description,
        raw.tags,
        customKeywords,
      );
      if (score < 2) continue;

      relevant++;
      const input: UpsertJobInput = {
        title: raw.title,
        company: raw.company,
        location: raw.location,
        isRemote: locCheck.isRemote,
        url: raw.url,
        source: raw.source,
        description: raw.description,
        salary: raw.salary,
        postedAt: raw.postedAt,
        matchScore: score,
        matchedKeywords: matched,
        status: "new",
      };

      const outcome = upsertJob(input);
      if (outcome.merged) {
        merged++;
        totalMerged++;
      } else {
        inserted++;
        totalInserted++;
      }
    }

    sources.push({
      source: taskName,
      fetched: rawJobs.length,
      relevant,
      inserted,
      merged,
    });
  }

  return {
    fetchedAt,
    totalInserted,
    totalMerged,
    sources,
  };
}

export function detectSourceFromUrl(rawUrl?: string): string {
  if (!rawUrl) return "bookmarklet";
  try {
    const host = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
    if (host.includes("indeed.")) return "indeed";
    if (host.includes("glassdoor.")) return "glassdoor";
    if (host.includes("linkedin.")) return "linkedin";
    if (host.includes("wellfound.") || host.includes("angel.")) return "wellfound";
    if (host.includes("lever.co")) return "lever";
    if (host.includes("greenhouse.io")) return "greenhouse";
    if (host.includes("workday.") || host.includes("myworkdayjobs.")) return "workday";
    if (host.includes("remotive.")) return "remotive";
    if (host.includes("remoteok.")) return "remoteok";
    if (host.includes("jobicy.")) return "jobicy";
    if (host.includes("himalayas.")) return "himalayas";
    if (host.includes("weworkremotely.")) return "weworkremotely";
    if (host.includes("workingnomads.")) return "workingnomads";
    if (host.includes("jobbank.gc.ca")) return "jobbank";
    if (host.includes("ziprecruiter.")) return "ziprecruiter";
    if (host.includes("monster.")) return "monster";
    return host.split(".").slice(0, 2).join(".") || "bookmarklet";
  } catch {
    return "bookmarklet";
  }
}

export function parseBookmarkletJob(payload: {
  title?: string;
  url?: string;
  text?: string;
  company?: string;
  role?: string;
  location?: string;
}): UpsertJobInput {
  const source = detectSourceFromUrl(payload.url);
  const rawTitle = (payload.title ?? "").trim();
  const text = (payload.text ?? "").trim();

  let role = (payload.role ?? "").trim();
  let company = (payload.company ?? "").trim();
  let location = (payload.location ?? "").trim();

  if (!role || !company) {
    // Strip common site suffixes like " | Indeed.com", " - Indeed.com", " | LinkedIn", " | Glassdoor"
    const cleaned = rawTitle
      .replace(/\s*[|\-–]\s*(Indeed\.com|Indeed|LinkedIn|Glassdoor|Wellfound|Job Bank).*$/i, "")
      .trim();

    // LinkedIn: "Acme Corp hiring Senior Software Engineer in Toronto, ON"
    const hiringMatch = cleaned.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+(.+))?$/i);
    if (hiringMatch) {
      if (!company) company = hiringMatch[1].trim();
      if (!role) role = hiringMatch[2].trim();
      if (!location && hiringMatch[3]) location = hiringMatch[3].trim();
    } else {
      // Indeed / generic: "Senior Software Engineer - Acme Corp - Toronto, ON"
      const parts = cleaned.split(/\s+[-–|]\s+/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        if (!role) role = parts[0];
        if (!company) company = parts[1];
        if (!location && parts.length >= 3) location = parts[2];
      } else if (cleaned && !role) {
        role = cleaned;
      }
    }
  }

  if (!role) role = "Imported Position";
  if (!company) company = "Unknown Company";
  if (!location && /\btoronto\b/i.test(text.slice(0, 600))) {
    location = "Toronto, ON";
  }
  const isRemote = /\bremote\b/i.test(`${role} ${location} ${text.slice(0, 600)}`);
  const { score, matched } = scoreCareerMatch(role, text);

  return {
    title: role,
    company,
    location,
    isRemote,
    url: payload.url ?? "",
    source,
    description: text,
    postedAt: new Date().toISOString(),
    matchScore: score,
    matchedKeywords: matched,
    status: "saved",
  };
}
