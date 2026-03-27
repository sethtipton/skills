import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { load } from 'cheerio';
import matter from 'gray-matter';

import {
  CandidateOverridesConfig,
  CandidateProfile,
  ResumeData,
} from './types.js';
import { LOCAL_RESUME_PATH, RESUME_FALLBACK_URL } from './paths.js';

function extractYearsExperience(input?: string) {
  if (!input) {
    return null;
  }

  const match = input.match(/(\d+)\+?\s+years?/i);
  return match ? Number(match[1]) : null;
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean).map((value) => value.trim()))];
}

async function readLocalResume(): Promise<ResumeData | null> {
  if (!existsSync(LOCAL_RESUME_PATH)) {
    return null;
  }

  const raw = await fs.readFile(LOCAL_RESUME_PATH, 'utf8');
  return matter(raw).data as ResumeData;
}

async function scrapeWebsiteFallback(): Promise<ResumeData> {
  const response = await fetch(RESUME_FALLBACK_URL, {
    signal: AbortSignal.timeout(15000),
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; job-watch/1.0)',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch resume fallback: ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const $ = load(html);

  const skillsText = $('#skills, #skills-title')
    .parent()
    .text()
    .split('\n')
    .map((line: string) => line.trim())
    .filter(Boolean);

  return {
    name: $('h1').first().text().trim(),
    role: $('h1').first().nextAll('p,h2,h3').first().text().trim() || $('h1').first().next().text().trim(),
    location: $('body').text().includes('Kent, OH') ? 'Kent, OH' : undefined,
    description: $('meta[name="description"]').attr('content') ?? undefined,
    profile: $('h2:contains("Profile")').next().text().trim(),
    skills: [
      {
        category: 'Scraped Skills',
        items: skillsText,
      },
    ],
    experience: [],
  };
}

export async function loadResumeData() {
  const localResume = await readLocalResume();
  if (localResume) {
    return {
      source: 'local_resume' as const,
      data: localResume,
    };
  }

  return {
    source: 'website_fallback' as const,
    data: await scrapeWebsiteFallback(),
  };
}

export async function buildCandidateProfile(
  overrides: CandidateOverridesConfig,
): Promise<CandidateProfile> {
  const resume = await loadResumeData();
  const skillGroups = resume.data.skills ?? [];
  const experience = resume.data.experience ?? [];

  return {
    generated_at: new Date().toISOString(),
    source: resume.source,
    resume_path: resume.source === 'local_resume' ? LOCAL_RESUME_PATH : undefined,
    resume_url: resume.source === 'website_fallback' ? RESUME_FALLBACK_URL : undefined,
    name: resume.data.name,
    current_role: resume.data.role,
    location: resume.data.location,
    summary: resume.data.profile ?? resume.data.description,
    years_experience: extractYearsExperience(resume.data.profile),
    skill_inventory: unique(skillGroups.flatMap((group) => group.items)),
    skill_categories: Object.fromEntries(
      skillGroups.map((group) => [group.category, unique(group.items)]),
    ),
    experience_titles: unique(experience.map((item) => item.title)),
    experience_companies: unique(experience.map((item) => item.company)),
    evidence: unique(
      experience.flatMap((item) => item.bullets ?? []).concat(resume.data.profile ?? []),
    ),
    overrides: overrides.candidate,
  };
}
