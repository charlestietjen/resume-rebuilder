# Resume Rebuilder — AGENTS.md

## Project Goal

Build a simple, local-first web application where the user can paste a job description (with optional tailoring notes) and generate:
1. A **tailored LaTeX resume** compiled to PDF using `latex/tectonic.exe`.
2. A **simple plain-text cover letter** tailored to the same job description.

Each generation request creates a new, self-contained directory under `outputs/` so every application is archived, reproducible, and easy to revisit.

---

## Inputs & Outputs

### Inputs
- **Job Description** (pasted text from the UI) + optional **User Notes** (e.g., specific projects/skills to emphasize or tone adjustments).
- **Master Profile** (`profile/master-profile.md`): The canonical source of truth for Charles Tietjen's contact details, experience, projects, skills, and education. Built from `latex/resume.tex` and expanded over time.
- **LaTeX Template** (derived from `latex/resume.tex` / `mteck.sty` preamble): Defines typography, colors, spacing, and custom macros (`\documentTitle`, `\headingBf`, `\headingIt`, `\resume_list`, `\itemTitle`).
- **Environment Config** (`.env`): `GEMINI_API_KEY` (and optional `GEMINI_MODEL` / `PORT`).

### Outputs
Each request generates a new directory:
`outputs/<YYYY-MM-DD>_<company>-<role>/` (with collision suffix if needed)

Containing:
- `resume.tex` — The rendered LaTeX source for the tailored resume.
- `resume.pdf` — The compiled PDF produced by `latex/tectonic.exe`.
- `cover_letter.txt` — Simple, plain-text cover letter tailored to the role.
- `job_description.txt` — Exact job description (and any user notes) submitted for this run.
- `metadata.json` — Run metadata (timestamp, company, role, model used, page count, warnings).

---

## Architecture

- **Runtime & Backend:** Deno 2 (`deno --version`: 2.5.6+) + TypeScript HTTP server.
  - Serves the single-page web UI and static/output PDFs.
  - Exposes endpoints to generate a new application package, list past runs in `outputs/`, and load/download artifacts from any run.
  - Calls the **Gemini API** (`GEMINI_API_KEY` from `.env`) to produce:
    - Structured JSON for the resume (Summary, Skills, Experience/Projects/Bullets, Education, plus extracted `company` and `role` slugs).
    - Plain text for the cover letter.
  - Deterministically renders the structured JSON into the LaTeX template with proper LaTeX character escaping (`&`, `%`, `$`, `#`, `_`, `{`, `}`, `~`, `^`, `\`).
  - Invokes `latex/tectonic.exe` to compile `resume.tex` -> `resume.pdf` inside the run's output directory and checks/warns if the compiled PDF exceeds 1 page.
- **Frontend UI:** Lightweight single-page web app (HTML/CSS/JS served by Deno).
  - Paste job description + optional notes -> **Generate**.
  - Embedded PDF preview of `resume.pdf`.
  - Copyable plain-text view of `cover_letter.txt`.
  - History sidebar listing previous runs in `outputs/`.

---

## Design Pillars

1. **Truthfulness & Grounding:** Never fabricate experience, titles, dates, metrics, or skills. All tailored resume bullets and cover letter claims must be grounded in `profile/master-profile.md`.
2. **Deterministic LaTeX Rendering:** Gemini outputs structured JSON rather than raw LaTeX. TypeScript handles LaTeX escaping and template rendering so `tectonic.exe` compilation stays reliable and visual styling stays consistent.
3. **One-Page Discipline:** Resumes target a crisp 1-page layout matching `latex/resume.tex`. Compilation checks page count and surfaces a clear warning if content overflows.
4. **Simplicity in Cover Letters:** Cover letters are plain text (`.txt`), concise, direct, and free of fluff or complex formatting.
5. **Reproducible Output Folders:** Every run is self-contained in `outputs/<YYYY-MM-DD>_<company>-<role>/` with its inputs, `.tex`, `.pdf`, `.txt`, and `metadata.json`.
6. **Local-First & Minimal Dependencies:** Runs locally with Deno and the bundled `latex/tectonic.exe` binary—no external database or heavy build pipeline required.
