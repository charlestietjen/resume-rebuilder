import { resolve } from "node:path";
import type { TailoredPackage } from "./types.ts";

const LATEX_SPECIAL_CHARS: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  "$": "\\$",
  "#": "\\#",
  "_": "\\_",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

/**
 * Escapes LaTeX special characters in plain text.
 */
export function escapeLatex(text: string): string {
  return text.replace(/[\\&%$#_{}~^]/g, (ch) => LATEX_SPECIAL_CHARS[ch] ?? ch);
}

/**
 * Converts **bold** markdown spans into \textbf{...} while escaping all LaTeX special characters.
 */
export function formatRichText(text: string): string {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts
    .map((part) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return `\\textbf{${escapeLatex(part.slice(2, -2))}}`;
      }
      return escapeLatex(part);
    })
    .join("");
}

const PREAMBLE = String.raw`%%%%
% MTecknology's Resume
%%%%
% Author: Michael Lustfield
% License: CC-BY-4
% - https://creativecommons.org/licenses/by/4.0/legalcode.txt
%%%%

\documentclass[letterpaper,10pt]{article}

% Dependencies
\usepackage[empty]{fullpage}
\usepackage{titlesec}
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\usepackage{fancyhdr}
\usepackage{bookmark}
\usepackage{lastpage}

% Serif
\usepackage{CormorantGaramond}
\usepackage{charter}

% Colors
\usepackage{xcolor}
\definecolor{accentTitle}{HTML}{0e6e55}
\definecolor{accentText}{HTML}{0e6e55}
\definecolor{accentLine}{HTML}{a16f0b}

% Misc. Options
\pagestyle{fancy}
\fancyhf{}
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
\urlstyle{same}

% Adjust Margins
\addtolength{\oddsidemargin}{-0.7in}
\addtolength{\evensidemargin}{-0.5in}
\addtolength{\textwidth}{1.19in}
\addtolength{\topmargin}{-0.7in}
\addtolength{\textheight}{1.4in}

\setlength{\columnsep}{-1pt}
\setlength{\tabcolsep}{0pt}
\setlength{\footskip}{3.7pt}
\raggedbottom
\raggedright

% ATS Readability
\ifx\pdfgentounicode\undefined\else
  \input{glyphtounicode}
  \pdfgentounicode=1
\fi

%-----------------%
% Custom Commands %
%-----------------%

\newcommand{\documentTitle}[2]{
  \begin{center}
    {\Huge\color{accentTitle} #1}
    \vspace{10pt}
    {\color{accentLine} \hrule}
    \vspace{2pt}
    \footnotesize{#2}
    \vspace{2pt}
    {\color{accentLine} \hrule}
  \end{center}
}

\newcommand{\documentFooter}[1]{
  \setlength{\footskip}{10.25pt}
  \fancyfoot[C]{\footnotesize #1}
}

\newcommand{\numberedPages}{
  \documentFooter{\thepage/\pageref{LastPage}}
}

\titleformat{\section}{
  \vspace{-5pt}
  \color{accentText}
  \raggedright\large\bfseries
}{}{0em}{}[\color{accentLine}\titlerule]

\newcommand{\tinysection}[1]{
  \phantomsection
  \addcontentsline{toc}{section}{#1}
  {\large{\bfseries\color{accentText}#1} {\color{accentLine} |}}
}

\newcommand{\heading}[2]{
  \hspace{10pt}#1\hfill#2\\
}

\newcommand{\headingBf}[2]{
  \heading{\textbf{#1}}{\textbf{#2}}
}

\newcommand{\headingIt}[2]{
  \heading{\textit{#1}}{\textit{#2}}
}

\newenvironment{resume_list}{
  \vspace{-7pt}
  \begin{itemize}[itemsep=-2pt, parsep=1pt, leftmargin=30pt]
}{
  \end{itemize}
}

\newcommand{\itemTitle}[1]{
  \item[] \underline{#1}\vspace{4pt}
}

\renewcommand\labelitemi{\textbullet}

\begin{document}

  %---------%
  % Heading %
  %---------%

  \documentTitle{Charles Tietjen}{
    \href{tel:+12892646158}{289-264-6158} ~ \textbar{} ~
    \href{mailto:tietjen.charles@gmail.com}{tietjen.charles@gmail.com} ~ \textbar{} ~
    \href{https://charlestietjen.ca}{https://charlestietjen.ca} \\[2pt]
    \href{https://linkedin.com/in/charles-tietjen-001/}{https://linkedin.com/in/charles-tietjen-001/} ~ \textbar{} ~
    \href{https://github.com/charlestietjen}{https://github.com/charlestietjen}
  }`;

/**
 * Normalizes en-dashes/em-dashes in date ranges to ASCII hyphens for reliable ATS PDF extraction.
 */
function normalizeDateRange(dates: string): string {
  return dates.replace(/\s*[–—]+\s*/g, " - ").replace(/\s*-{2,3}\s*/g, " - ");
}

/**
 * Renders structured resume data into the deterministic LaTeX template.
 */
export function renderResumeTex(data: TailoredPackage): string {
  const lines: string[] = [PREAMBLE, ""];

  // Summary
  lines.push("  %---------%");
  lines.push("  % Summary %");
  lines.push("  %---------%");
  lines.push("");
  lines.push("  \\section{Summary}");
  lines.push("  \\begin{itemize}[itemsep=-2pt, parsep=1pt, leftmargin=10pt, label={}]");
  lines.push(`    \\item ${formatRichText(data.summary)}`);
  lines.push("  \\end{itemize}");
  lines.push("");

  // Skills
  lines.push("  %--------%");
  lines.push("  % Skills %");
  lines.push("  %--------%");
  lines.push("");
  lines.push("  \\section{Skills}");
  lines.push("");
  lines.push("  \\begin{itemize}[itemsep=-2pt, parsep=1pt, leftmargin=10pt, label={}]");
  for (const skill of data.skills) {
    const category = escapeLatex(skill.category);
    const items = skill.items.map((item) => escapeLatex(item)).join(", ");
    lines.push(`    \\item \\textbf{${category}:} ${items}`);
  }
  lines.push("  \\end{itemize}");
  lines.push("");

  // Experience
  lines.push("  %------------%");
  lines.push("  % Experience %");
  lines.push("  %------------%");
  lines.push("");
  lines.push("  \\section{Experience}");
  lines.push("");

  for (const entry of data.experience) {
    lines.push(
      `  \\headingBf{${escapeLatex(entry.company)}}{${escapeLatex(normalizeDateRange(entry.dates))}}`,
    );
    if (entry.title && entry.title.trim().length > 0) {
      lines.push(`  \\headingIt{${escapeLatex(entry.title)}}{}`);
    }
    lines.push("  \\begin{resume_list}");
    entry.projects.forEach((project, idx) => {
      if (idx > 0) {
        lines.push("    \\vspace{3pt}");
      }
      if (project.name && project.name.trim().length > 0) {
        lines.push(`    \\itemTitle{${escapeLatex(project.name)}}`);
      }
      for (const bullet of project.bullets) {
        lines.push(`    \\item ${formatRichText(bullet)}`);
      }
    });
    lines.push("  \\end{resume_list}");
    lines.push("  \\vspace{4pt}");
    lines.push("");
  }

  // Education
  lines.push("  %-----------%");
  lines.push("  % Education %");
  lines.push("  %-----------%");
  lines.push("");
  lines.push("  \\section{Education}");
  lines.push("");
  for (const edu of data.education) {
    lines.push(
      `  \\headingBf{${escapeLatex(edu.institution)}}{${escapeLatex(normalizeDateRange(edu.date))}}`,
    );
    lines.push(`  \\headingIt{${escapeLatex(edu.degree)}}{}`);
  }
  lines.push("");
  lines.push("\\end{document}");
  lines.push("");

  return lines.join("\n");
}

/**
 * Estimates the PDF page count by inspecting PDF page objects.
 */
export async function getPdfPageCount(pdfPath: string): Promise<number | null> {
  try {
    const bytes = await Deno.readFile(pdfPath);
    const text = new TextDecoder("latin1").decode(bytes);
    const countMatch = text.match(/\/Type\s*\/Pages\b[\s\S]*?\/Count\s+(\d+)/);
    if (countMatch) {
      return Number.parseInt(countMatch[1], 10);
    }
    const pageMatches = text.match(/\/Type\s*\/Page\b(?!s)/g);
    return pageMatches ? pageMatches.length : null;
  } catch {
    return null;
  }
}

/**
 * Compiles resume.tex to resume.pdf using tectonic.exe inside outDir.
 */
export async function compileLatex(
  texFileName: string,
  outDir: string,
  tectonicPath: string,
): Promise<{ pdfPath: string; pageCount: number | null; warnings: string[] }> {
  const absTectonic = resolve(tectonicPath);
  const absOutDir = resolve(outDir);

  const cmd = new Deno.Command(absTectonic, {
    args: ["--print", texFileName],
    cwd: absOutDir,
    stdout: "piped",
    stderr: "piped",
  });

  const result = await cmd.output();
  const stdout = new TextDecoder().decode(result.stdout);
  const stderr = new TextDecoder().decode(result.stderr);

  if (!result.success) {
    throw new Error(
      `Tectonic compilation failed (exit ${result.code}):\n${stderr || stdout}`,
    );
  }

  const pdfName = texFileName.replace(/\.tex$/i, ".pdf");
  const pdfPath = resolve(absOutDir, pdfName);

  const stdoutPageMatch = stdout.match(/Output written on .*?\((\d+)\s+pages?/i);
  const pageCount = stdoutPageMatch
    ? Number.parseInt(stdoutPageMatch[1], 10)
    : await getPdfPageCount(pdfPath);

  const warnings: string[] = [];
  if (pageCount !== null && pageCount > 1) {
    warnings.push(
      `Resume compiled to ${pageCount} pages (target is 1 page). Consider trimming bullets or adding a note to keep it concise.`,
    );
  }

  return { pdfPath, pageCount, warnings };
}
