import { GoogleGenAI, Type } from "@google/genai";
import type { GenerateRequest, TailoredPackage } from "./types.ts";

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    company: {
      type: Type.STRING,
      description: "Target company name extracted from the job description (or 'Unknown Company' if omitted).",
    },
    role: {
      type: Type.STRING,
      description: "Target role title extracted from the job description (or 'Software Engineer' if omitted).",
    },
    summary: {
      type: Type.STRING,
      description: "Tailored 1-2 sentence professional summary grounded in the master profile.",
    },
    skills: {
      type: Type.ARRAY,
      description: "3 to 4 skill categories ordered by relevance to the job description.",
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          items: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ["category", "items"],
      },
    },
    experience: {
      type: Type.ARRAY,
      description: "Work experience entries grounded strictly in the master profile, tailored in emphasis to fit 1 page.",
      items: {
        type: Type.OBJECT,
        properties: {
          company: { type: Type.STRING },
          dates: { type: Type.STRING },
          title: { type: Type.STRING },
          projects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                bullets: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ["bullets"],
            },
          },
        },
        required: ["company", "dates", "projects"],
      },
    },
    education: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          institution: { type: Type.STRING },
          date: { type: Type.STRING },
          degree: { type: Type.STRING },
        },
        required: ["institution", "date", "degree"],
      },
    },
    coverLetter: {
      type: Type.STRING,
      description: "Simple, direct plain-text cover letter tailored to the role and grounded in the master profile. No markdown formatting.",
    },
  },
  required: [
    "company",
    "role",
    "summary",
    "skills",
    "experience",
    "education",
    "coverLetter",
  ],
};

const SYSTEM_INSTRUCTION = `You are an expert technical resume and cover letter writer.
Your job is to tailor Charles Tietjen's resume and cover letter to a specific job description using ONLY facts from his Master Profile.

STRICT RULES:
1. TRUTHFULNESS: Never fabricate companies, titles, dates, metrics, degrees, or skills not present in the Master Profile.
2. ONE-PAGE RESUME BUDGET: Keep the tailored resume concise enough to fit cleanly on 1 US Letter page.
   - Summary: 1-2 tight sentences.
   - Skills: 3-4 categories, prioritizing skills mentioned in the job description that Charles actually has.
   - Experience: Preserve exact company names, titles, and dates from the Master Profile. Select and tailor bullet phrasing to highlight relevant experience. You may wrap key technologies or terms in **bold** (e.g., **Deno**, **TypeScript**).
   - Education: Preserve exact institution, date, and degree.
3. PLAIN-TEXT COVER LETTER:
   - Write a simple, direct, genuine plain-text cover letter (no markdown, no bullet lists, no buzzword fluff).
   - 3 to 4 short paragraphs: opening (role & why it fits), 1-2 paragraphs connecting specific real projects/experience from the Master Profile to the job requirements, and a brief closing signed "Charles Tietjen".
4. OUTPUT FORMAT: Return valid JSON matching the provided schema.`;

export async function generateTailoredPackage(
  req: GenerateRequest,
  masterProfile: string,
  apiKey: string,
  model: string,
): Promise<TailoredPackage> {
  const ai = new GoogleGenAI({ apiKey });

  const userPromptParts = [
    "## Master Profile",
    masterProfile,
    "",
    "## Job Description",
    req.jobDescription.trim(),
  ];

  if (req.notes && req.notes.trim().length > 0) {
    userPromptParts.push("", "## User Tailoring Notes", req.notes.trim());
  }

  if (req.companyOverride && req.companyOverride.trim().length > 0) {
    userPromptParts.push("", `Target Company Override: ${req.companyOverride.trim()}`);
  }
  if (req.roleOverride && req.roleOverride.trim().length > 0) {
    userPromptParts.push("", `Target Role Override: ${req.roleOverride.trim()}`);
  }

  const response = await ai.models.generateContent({
    model,
    contents: userPromptParts.join("\n"),
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsed = JSON.parse(rawText) as TailoredPackage;

  if (req.companyOverride && req.companyOverride.trim().length > 0) {
    parsed.company = req.companyOverride.trim();
  }
  if (req.roleOverride && req.roleOverride.trim().length > 0) {
    parsed.role = req.roleOverride.trim();
  }

  return parsed;
}
