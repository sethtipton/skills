const NOISE_PATTERNS = [
  /read full description[\s\S]*$/i,
  /important notice[\s\S]*$/i,
  /official emails? from the company[\s\S]*$/i,
  /under no circumstances[\s\S]*$/i,
  /equal opportunity employer[\s\S]*$/i,
  /qualified applicants will receive consideration[\s\S]*$/i,
  /we encourage candidates from all backgrounds to apply[\s\S]*$/i,
  /what the team is saying[\s\S]*$/i,
  /am i a good fit\??[\s\S]*$/i,
  /view all jobs at[\s\S]*$/i,
  /report job[\s\S]*$/i,
  /apply instructions[\s\S]*$/i,
  /create free account[\s\S]*$/i,
  /already have an account\??[\s\S]*$/i,
];

const CANONICAL_HEADINGS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'Role summary', aliases: ['About the role', 'Overview', 'Position Summary', 'About you'] },
  { canonical: 'Responsibilities', aliases: ['Responsibilities', "What you'll do", 'What you will do'] },
  { canonical: 'Requirements', aliases: ['What we look for', 'Requirements', 'Required qualifications', 'Minimum qualifications', 'Qualifications'] },
  { canonical: 'Nice to have', aliases: ['Nice to have', 'Preferred qualifications', 'Bonus points'] },
  { canonical: 'Compensation', aliases: ['Compensation', 'Salary', 'Competitive Salary'] },
  { canonical: 'Benefits', aliases: ['Benefits', 'What we offer'] },
  { canonical: 'Top skills', aliases: ['Top skills', 'Skills'] },
];

const CONSTRAINT_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Security clearance required or obtainable', pattern: /\bsecurity clearance\b|\bactive clearance\b|\bability to obtain\b/i },
  { label: 'Travel required', pattern: /\btravel\b|\bonsite at least quarterly\b/i },
  { label: 'Onsite or hybrid expectations', pattern: /\bonsite\b|\bhybrid\b/i },
  { label: 'Remote mentioned', pattern: /\bremote\b/i },
  { label: 'Visa or citizenship constraint', pattern: /\bvisa\b|\bcitizenship\b/i },
];

function normalizeWhitespace(input: string) {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function insertHeadingBreaks(input: string) {
  let output = input;
  for (const heading of CANONICAL_HEADINGS.flatMap((entry) => entry.aliases)) {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    output = output.replace(new RegExp(`\\s*${escaped}\\s*:?[ \\t]*`, 'gi'), `\n\n${heading}\n`);
  }

  output = output.replace(/\s+Read Full Description\s+/gi, '\n\nRead Full Description\n');
  output = output.replace(/([.!?])\s+(?=[A-Z][a-z]{2,}\b)/g, '$1\n');
  output = output.replace(/([a-z0-9)])\s+(?=(?:About the role|Overview|What you'll do|What you will do|Responsibilities|What we look for|Requirements|Required qualifications|Nice to have|Benefits|Compensation|Top skills|Read Full Description)\b)/gi, '$1\n\n');
  return output;
}

function stripNoise(input: string) {
  let output = input;
  for (const pattern of NOISE_PATTERNS) {
    output = output.replace(pattern, '').trim();
  }
  return output;
}

function canonicalHeading(line: string) {
  const trimmed = line.trim().replace(/:$/, '');
  for (const entry of CANONICAL_HEADINGS) {
    if (entry.aliases.some((alias) => alias.toLowerCase() === trimmed.toLowerCase())) {
      return entry.canonical;
    }
  }
  return null;
}

function splitListLikeContent(value: string) {
  return value
    .split('\n')
    .map((line) => line.trim())
    .flatMap((line) => {
      if (!line) {
        return [];
      }

      if (/^[-*•]\s+/.test(line)) {
        return [line.replace(/^[-*•]\s+/, '').trim()];
      }

      return line
        .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
        .map((item) => item.trim())
        .filter(Boolean);
    });
}

function unique<T>(values: T[]) {
  return [...new Set(values)];
}

function isString(value: string | null): value is string {
  return typeof value === 'string';
}

function normalizeSkillName(value: string) {
  const compact = value.replace(/\s+/g, ' ').trim();
  if (!compact) {
    return null;
  }

  const wordCount = compact.split(/\s+/).length;

  const lower = compact.toLowerCase();
  const aliases: Record<string, string> = {
    react: 'React',
    typescript: 'TypeScript',
    'type script': 'TypeScript',
    javascript: 'JavaScript',
    'node.js': 'Node.js',
    nodejs: 'Node.js',
    postgres: 'Postgres',
    postgresql: 'Postgres',
    openfga: 'OpenFGA',
    graphql: 'GraphQL',
    storybook: 'Storybook',
    aws: 'AWS',
    gcp: 'GCP',
    azure: 'Azure',
    accessibility: 'Accessibility',
    'design systems': 'Design Systems',
    angular: 'Angular',
    vue: 'Vue',
    redux: 'Redux',
    'next.js': 'Next.js',
    nextjs: 'Next.js',
  };

  if (aliases[lower]) {
    return aliases[lower];
  }

  if (
    compact.length > 32 ||
    wordCount > 3 ||
    /[.!?]/.test(compact) ||
    /\b(and|with|experience|familiarity|knowledge|ability|willingness|is|an|the|to|for|of)\b/i.test(compact)
  ) {
    return null;
  }

  if (!/^[A-Za-z0-9.+# -]+$/.test(compact)) {
    return null;
  }

  return compact;
}

function extractTopSkills(text: string, sectionContent?: string) {
  const fromSection = (sectionContent ?? '')
    .split(/\n|,|\u2022/g)
    .map((value) => normalizeSkillName(value))
    .filter(isString);

  if (fromSection.length > 0) {
    return unique(fromSection).slice(0, 10);
  }

  const matches = text.match(
    /\b(React|TypeScript|JavaScript|Next\.js|Nextjs|Node\.js|Nodejs|Postgres|PostgreSQL|OpenFGA|GraphQL|Storybook|AWS|GCP|Azure|Accessibility|Design Systems|Angular|Vue|Redux)\b/gi,
  );
  return unique((matches ?? []).map((value) => normalizeSkillName(value)).filter(isString)).slice(0, 10);
}

function extractTopSkillsSectionFromRaw(input: string) {
  const match = input.match(
    /top skills\s*([\s\S]*?)(?=\b(?:why it matched|why it might not|source metadata|verification|what the team is saying|important notice|read full description)\b|$)/i,
  );

  return match?.[1]?.trim() ?? '';
}

function cleanSectionItems(items: string[], kind: 'compensation' | 'benefits' | 'generic') {
  return items
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => {
      if (kind !== 'generic' && /^(competitive|salary|benefits|the)$/i.test(item)) {
        return false;
      }

      if (/^(view all jobs|report job|read full description|log in)$/i.test(item)) {
        return false;
      }

      return true;
    });
}

export type CleanedPostingView = {
  cleanedText: string;
  roleSummary: string[];
  responsibilities: string[];
  requirements: string[];
  niceToHave: string[];
  compensation: string[];
  benefits: string[];
  constraints: string[];
  topSkills: string[];
};

export function buildCleanedPostingView(input: string): CleanedPostingView {
  const normalizedInput = normalizeWhitespace(input);
  const topSkillsSection = extractTopSkillsSectionFromRaw(normalizedInput);
  const normalized = stripNoise(insertHeadingBreaks(normalizeWhitespace(input)));
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const sections = new Map<string, string[]>();
  let current = 'Role summary';

  for (const line of lines) {
    const heading = canonicalHeading(line);
    if (heading) {
      current = heading;
      if (!sections.has(current)) {
        sections.set(current, []);
      }
      continue;
    }

    const items = sections.get(current) ?? [];
    items.push(line);
    sections.set(current, items);
  }

  const cleanedText = normalized;
  const compensationSection = cleanSectionItems(
    splitListLikeContent((sections.get('Compensation') ?? []).join('\n')),
    'compensation',
  );
  const benefitsSection = cleanSectionItems(
    splitListLikeContent((sections.get('Benefits') ?? []).join('\n')),
    'benefits',
  );
  const requirementSection = cleanSectionItems(
    splitListLikeContent((sections.get('Requirements') ?? []).join('\n')),
    'generic',
  );
  const responsibilitySection = cleanSectionItems(
    splitListLikeContent((sections.get('Responsibilities') ?? []).join('\n')),
    'generic',
  );
  const niceToHaveSection = cleanSectionItems(
    splitListLikeContent((sections.get('Nice to have') ?? []).join('\n')),
    'generic',
  );
  const roleSummary = cleanSectionItems(
    splitListLikeContent((sections.get('Role summary') ?? []).join('\n')),
    'generic',
  ).slice(0, 4);
  const constraints = unique(
    CONSTRAINT_PATTERNS.filter((entry) => entry.pattern.test(cleanedText)).map((entry) => entry.label),
  );

  return {
    cleanedText,
    roleSummary,
    responsibilities: responsibilitySection.slice(0, 6),
    requirements: requirementSection.slice(0, 6),
    niceToHave: niceToHaveSection.slice(0, 5),
    compensation: compensationSection.slice(0, 4),
    benefits: benefitsSection.slice(0, 4),
    constraints,
    topSkills: extractTopSkills(cleanedText, topSkillsSection || (sections.get('Top skills') ?? []).join('\n')),
  };
}
