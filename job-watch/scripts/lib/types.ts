export type SourceTrustTier = 'high' | 'medium' | 'low';
export type FetchMode = 'http' | 'browser' | 'browser_login';
export type CollectionPolicy = 'official_api' | 'public_ats_api' | 'public_html' | 'manual_browser';
export type AutomationPolicy = 'scheduled_safe' | 'manual_only';
export type RiskTier = 'low' | 'medium' | 'high';
export type ExecutionPolicy = 'manual' | 'scheduled_safe';
export type JobVerificationMethod = 'http' | 'browser' | 'browser_login' | 'web' | 'imported';
export type CompletenessField =
  | 'company'
  | 'summary'
  | 'canonical_url'
  | 'posted_at'
  | 'external_job_id';
export type CompletenessExpectation = Partial<Record<CompletenessField, number>>;
export type YieldTrend = 'up' | 'flat' | 'down' | 'insufficient_history';

export interface SourceConfig {
  id: string;
  name: string;
  enabled: boolean;
  kind: string;
  trust_tier: SourceTrustTier;
  official: boolean;
  fetch_mode: FetchMode;
  parser: string;
  run_modes?: string[];
  rate_limit_per_minute?: number;
  verification_required?: boolean;
  requires_live_verification?: boolean;
  dedupe_priority?: number;
  collection_policy?: CollectionPolicy;
  automation_policy?: AutomationPolicy;
  risk_tier?: RiskTier;
  connector?: string;
  expected_completeness?: CompletenessExpectation;
  notes?: string;
  url: string;
}

export interface SourceCatalog {
  defaults?: Record<string, unknown>;
  sources: SourceConfig[];
}

export interface SearchProfile {
  id: string;
  enabled: boolean;
  role_family: string;
  target_titles: string[];
  adjacent_titles?: string[];
  search_terms?: string[];
  minimum_seniority?: string;
  allowed_seniority?: string[];
  must_have_skill_clusters?: string[];
  nice_to_have_skill_clusters?: string[];
  hard_exclusions?: string[];
  stretch_mode?: string;
  max_stretch_gap?: number;
}

export interface ProfilesConfig {
  profiles: SearchProfile[];
}

export interface PreferencesConfig {
  preferences: Record<string, unknown>;
}

export interface CandidateOverridesConfig {
  candidate: Record<string, unknown>;
}

export interface ResumeSkillGroup {
  category: string;
  items: string[];
}

export interface ResumeExperienceItem {
  company: string;
  title: string;
  location?: string;
  years?: string;
  bullets?: string[];
}

export interface ResumeData {
  name?: string;
  role?: string;
  location?: string;
  description?: string;
  profile?: string;
  experience?: ResumeExperienceItem[];
  skills?: ResumeSkillGroup[];
}

export interface CandidateProfile {
  generated_at: string;
  source: 'local_resume' | 'website_fallback';
  resume_path?: string;
  resume_url?: string;
  name?: string;
  current_role?: string;
  location?: string;
  summary?: string;
  years_experience?: number | null;
  skill_inventory: string[];
  skill_categories: Record<string, string[]>;
  experience_titles: string[];
  experience_companies: string[];
  evidence: string[];
  overrides: Record<string, unknown>;
}

export interface FetchManifestSource {
  id: string;
  name: string;
  fetch_mode: FetchMode;
  url: string;
  trust_tier: SourceTrustTier;
  collection_policy: CollectionPolicy;
  automation_policy: AutomationPolicy;
  risk_tier: RiskTier;
  notes?: string;
  enabled: boolean;
}

export interface FetchManifest {
  generated_at: string;
  resume_source: string;
  execution_policy?: ExecutionPolicy;
  enabled_profiles: string[];
  search_terms: string[];
  sources: FetchManifestSource[];
}

export interface RawJobRecord {
  title: string;
  company?: string;
  canonical_company?: string;
  location?: string;
  employment_type?: string;
  compensation?: string;
  source_id: string;
  source_name: string;
  source_kind?: string;
  source_trust_tier?: SourceTrustTier;
  source_collection_policy?: CollectionPolicy;
  source_automation_policy?: AutomationPolicy;
  source_risk_tier?: RiskTier;
  url: string;
  canonical_url?: string;
  canonical_source_key?: string;
  external_job_id?: string;
  summary?: string;
  posted_at?: string;
  remote_policy?: string;
  role_family?: string;
  canonical_title?: string;
  matched_skill_clusters?: string[];
  raw_text?: string;
  verification_ok?: boolean;
  verification_method?: JobVerificationMethod;
  verification_checked_at?: string;
  verification_final_url?: string;
  verification_closed?: boolean;
  verification_note?: string;
}

export interface EvaluatedJob {
  canonical_job_id: string;
  score: number;
  confidence: number;
  fit_bucket: 'strong_match' | 'stretch_match' | 'quick_look';
  component_scores: Record<string, number>;
  why_it_matched: string[];
  why_it_might_not: string[];
  job: RawJobRecord;
}

export interface RejectedJobRecord {
  canonical_job_id: string;
  title: string;
  company?: string;
  source_id: string;
  rejected_by: string;
  reason: string;
  evaluated_at: string;
}

export interface TitleTaxonomyEntry {
  canonical: string;
  role_family: string;
  seniority?: string;
  aliases?: string[];
}

export interface TitleTaxonomyConfig {
  titles: TitleTaxonomyEntry[];
}

export interface SkillClusterConfig {
  aliases?: string[];
}

export interface SkillTaxonomyConfig {
  skill_clusters: Record<string, SkillClusterConfig>;
}

export interface SourceQaMetrics {
  raw_count: number;
  completeness: Record<string, number>;
  expected_completeness: CompletenessExpectation;
  recent_average_raw_count: number | null;
  recent_nonzero_runs: number;
  yield_trend: YieldTrend;
  warnings: string[];
  alerts: string[];
}

export interface SourceQaSnapshot {
  generated_at: string;
  execution_policy: ExecutionPolicy;
  sources: Record<string, SourceQaMetrics>;
}
