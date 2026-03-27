export type SourceTrustTier = 'high' | 'medium' | 'low';
export type FetchMode = 'http';
export type SourceParser = 'rss' | 'github_releases' | 'react_blog_html';

export interface SourceConfig {
  id: string;
  name: string;
  enabled: boolean;
  kind: string;
  trust_tier: SourceTrustTier;
  official: boolean;
  fetch_mode: FetchMode;
  parser: SourceParser;
  run_modes?: string[];
  items_limit?: number;
  url: string;
}

export interface SourceCatalog {
  defaults?: {
    user_agent?: string;
    request_timeout_ms?: number;
    rss_item_limit?: number;
    github_release_limit?: number;
    html_item_limit?: number;
  };
  sources: SourceConfig[];
}

export interface FetchManifestSource {
  id: string;
  name: string;
  parser: SourceParser;
  fetch_mode: FetchMode;
  url: string;
  trust_tier: SourceTrustTier;
  enabled: boolean;
}

export interface FetchManifest {
  generated_at: string;
  sources: FetchManifestSource[];
}

export interface SourceHealthRecord {
  last_checked_at: string;
  ok: boolean;
  status?: number;
  title?: string | null;
  source_url: string;
  final_url?: string;
  mode: FetchMode;
  note?: string;
  error?: string;
}

export interface SourceNote {
  id: string;
  source_id: string;
  source_name: string;
  source_kind?: string;
  title: string;
  summary?: string;
  url: string;
  published_at?: string;
  author?: string;
  official: boolean;
  trust_tier: SourceTrustTier;
  tags?: string[];
  normalized_title?: string;
  signal_score?: number;
  score_reasons?: string[];
  merged_source_ids?: string[];
  merged_urls?: string[];
  merged_titles?: string[];
  duplicate_count?: number;
}

export interface SourceNotesFile {
  generated_at: string;
  signal_count: number;
  sources: Array<{
    id: string;
    name: string;
    url: string;
    parser: SourceParser;
    item_count: number;
  }>;
  raw_signals?: SourceNote[];
  signals: SourceNote[];
}

export interface CurriculumBacklogCategory {
  id: string;
  summary: string;
  concepts: string[];
}

export interface CurriculumBacklog {
  categories: CurriculumBacklogCategory[];
}

export interface PreferencesConfig {
  preferences: {
    timezone: string;
    lesson_categories: string[];
    history_window_days: number;
    signal_limit_for_prompt: number;
  };
}

export interface TopicHistoryEntry {
  date: string;
  category: string;
  title: string;
  topic_slug: string;
  source_links: string[];
  source_ids?: string[];
}

export interface TopicsDb {
  history: TopicHistoryEntry[];
}

export interface GeneratedLesson {
  category: string;
  raw_markdown: string;
  title: string;
  topic_slug: string;
  why_this_matters: string;
  eli5: string;
  when_youd_use_it: string;
  code_example: string;
  common_mistake: string;
  modern_best_practice: string;
  industry_signal?: string;
  connections: string;
  practice_task: string;
  takeaway: string;
  source_links: string[];
  source_ids?: string[];
}

export interface GeneratedLessonsFile {
  generated_at: string;
  provider: string;
  model: string;
  source_notes_path: string;
  markdown_path: string;
  raw_markdown: string;
  lessons: GeneratedLesson[];
  validation_notes?: string[];
}
