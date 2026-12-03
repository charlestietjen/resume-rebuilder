export interface SkillCategory {
  category: string;
  items: string[];
}

export interface ExperienceProject {
  name?: string;
  bullets: string[];
}

export interface ExperienceEntry {
  company: string;
  dates: string;
  title?: string;
  projects: ExperienceProject[];
}

export interface EducationEntry {
  institution: string;
  date: string;
  degree: string;
}

export interface TailoredPackage {
  company: string;
  role: string;
  summary: string;
  skills: SkillCategory[];
  experience: ExperienceEntry[];
  education: EducationEntry[];
  coverLetter: string;
}

export interface RunMetadata {
  id: string;
  createdAt: string;
  company: string;
  role: string;
  model: string;
  pageCount: number | null;
  warnings: string[];
}

export interface GenerateRequest {
  jobDescription: string;
  notes?: string;
  companyOverride?: string;
  roleOverride?: string;
  jobId?: number;
}

export type JobStatus = "new" | "saved" | "applied" | "archived";

export type ApplicationStage =
  | "applied"
  | "screening"
  | "interview"
  | "offer"
  | "rejected"
  | "ghosted"
  | "withdrawn";

export interface ExternalUrl {
  source: string;
  url: string;
}

export interface ApplicationRecord {
  jobId: number;
  appliedAt: string;
  appliedVia: string;
  warmIntroSent: boolean;
  warmIntroTo: string;
  warmIntroChannel: string;
  warmIntroSentAt: string | null;
  replyReceived: boolean;
  replyReceivedAt: string | null;
  replySummary: string;
  stage: ApplicationStage;
  notes: string;
  updatedAt: string;
}

export interface JobRecord {
  id: number;
  dedupeKey: string;
  title: string;
  company: string;
  location: string;
  isRemote: boolean;
  url: string;
  externalUrls: ExternalUrl[];
  sources: string[];
  primarySource: string;
  description: string;
  salary: string;
  postedAt: string | null;
  fetchedAt: string;
  updatedAt: string;
  matchScore: number;
  matchedKeywords: string[];
  status: JobStatus;
  appliedAt: string | null;
  runId: string | null;
  notes: string;
  tags: string[];
  application: ApplicationRecord | null;
}

export interface UpsertJobInput {
  title: string;
  company: string;
  location?: string;
  isRemote?: boolean;
  url?: string;
  source: string;
  description?: string;
  salary?: string;
  postedAt?: string | null;
  matchScore?: number;
  matchedKeywords?: string[];
  status?: JobStatus;
  tags?: string[];
}

export interface PortalSourceStats {
  source: string;
  fetched: number;
  relevant: number;
  inserted: number;
  merged: number;
  error?: string;
}

export interface FetchJobsSummary {
  fetchedAt: string;
  totalInserted: number;
  totalMerged: number;
  sources: PortalSourceStats[];
}
