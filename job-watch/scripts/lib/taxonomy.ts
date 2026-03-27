import { readYamlFile } from './io.js';
import { CONFIG_PATHS } from './paths.js';
import {
  SkillTaxonomyConfig,
  TitleTaxonomyConfig,
  TitleTaxonomyEntry,
} from './types.js';

export type LoadedTaxonomies = {
  titleTaxonomy: TitleTaxonomyConfig;
  skillTaxonomy: SkillTaxonomyConfig;
};

export type TitleMatch = {
  canonical: string;
  roleFamily: string;
  seniority?: string;
  matchedAlias: string;
};

function normalize(input?: string) {
  return (input ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

export async function loadTaxonomies(): Promise<LoadedTaxonomies> {
  const [titleTaxonomy, skillTaxonomy] = await Promise.all([
    readYamlFile<TitleTaxonomyConfig>(CONFIG_PATHS.titleTaxonomy),
    readYamlFile<SkillTaxonomyConfig>(CONFIG_PATHS.skillTaxonomy),
  ]);

  return { titleTaxonomy, skillTaxonomy };
}

export function titleAliases(entry: TitleTaxonomyEntry) {
  return unique([entry.canonical, ...(entry.aliases ?? [])].map((value) => value.trim()).filter(Boolean));
}

export function matchTitleTaxonomy(title: string, taxonomy: TitleTaxonomyConfig): TitleMatch | null {
  const normalizedTitle = normalize(title);
  const candidates = taxonomy.titles
    .flatMap((entry) =>
      titleAliases(entry).map((alias) => ({
        entry,
        alias,
        normalizedAlias: normalize(alias),
      })),
    )
    .filter((candidate) => candidate.normalizedAlias && normalizedTitle.includes(candidate.normalizedAlias))
    .sort((left, right) => right.normalizedAlias.length - left.normalizedAlias.length);

  const best = candidates[0];
  if (!best) {
    return null;
  }

  return {
    canonical: best.entry.canonical,
    roleFamily: best.entry.role_family,
    seniority: best.entry.seniority,
    matchedAlias: best.alias,
  };
}

export function inferSeniority(title: string, taxonomy?: TitleTaxonomyConfig) {
  const taxonomyMatch = taxonomy ? matchTitleTaxonomy(title, taxonomy) : null;
  if (taxonomyMatch?.seniority) {
    return taxonomyMatch.seniority.toLowerCase();
  }

  const text = normalize(title);
  if (text.includes('principal')) return 'principal';
  if (text.includes('staff')) return 'staff';
  if (text.includes('lead')) return 'lead';
  if (text.includes('senior') || text.includes('sr.')) return 'senior';
  if (
    text.includes('new grad') ||
    text.includes('new graduate') ||
    text.includes('graduate') ||
    text.includes('entry level') ||
    text.includes('entry-level') ||
    text.includes('intern') ||
    text.includes('apprentice')
  ) {
    return 'entry';
  }
  if (text.includes('mid')) return 'mid';
  if (text.includes('junior') || text.includes('jr.')) return 'junior';
  return 'unknown';
}

export function gatherTitlePhrases(taxonomy: TitleTaxonomyConfig) {
  return unique(
    taxonomy.titles.flatMap((entry) => titleAliases(entry).map((value) => normalize(value))).filter(Boolean),
  );
}

export function skillClusterHits(text: string, taxonomy: SkillTaxonomyConfig) {
  const normalizedText = normalize(text);
  const hits: Record<string, string[]> = {};

  for (const [cluster, config] of Object.entries(taxonomy.skill_clusters ?? {})) {
    const aliases = unique((config.aliases ?? []).map((value) => value.trim()).filter(Boolean));
    const matched = aliases.filter((alias) => normalizedText.includes(normalize(alias)));
    if (matched.length > 0) {
      hits[cluster] = matched;
    }
  }

  return hits;
}

export function freshnessRatio(postedAt?: string) {
  if (!postedAt) {
    return 0.35;
  }

  const parsed = new Date(postedAt);
  if (Number.isNaN(parsed.getTime())) {
    return 0.35;
  }

  const ageMs = Date.now() - parsed.getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);

  if (ageDays <= 3) return 1;
  if (ageDays <= 7) return 0.85;
  if (ageDays <= 14) return 0.7;
  if (ageDays <= 30) return 0.5;
  if (ageDays <= 45) return 0.3;
  return 0.15;
}
