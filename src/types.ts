export type SourceKind = "rss" | "blog" | "documentation" | "linkedin" | "manual";
export type TrustTier = "official" | "expert" | "community" | "social";
export type SourceHealth = "healthy" | "manual" | "attention";

export interface Source {
  id: string;
  name: string;
  url: string;
  kind: SourceKind;
  tier: TrustTier;
  method: string;
  enabled: boolean;
  platforms: string[];
  tags: string[];
  notes: string;
  health: SourceHealth;
  lastChecked?: string;
  collectionMode?: "automatic" | "browser-assisted" | "reference";
}

export type GuidancePriority = "critical" | "high" | "normal" | "watch";

export interface Guidance {
  id: string;
  title: string;
  audience: string;
  lensHashtag: string;
  need: string;
  priority: GuidancePriority;
  effectiveDate: string;
  tags: string[];
  matchTerms: string[];
  active: boolean;
}

export type EvidenceGrade = "confirmed" | "commentary" | "ahead-of-docs";
export type SignalStatus =
  | "Generally available"
  | "Public preview"
  | "Private preview"
  | "Coming soon"
  | "Changed"
  | "Retiring"
  | "Not specified";

export type ProtectedClass =
  | "breaking-change"
  | "hard-date"
  | "security"
  | "licensing"
  | "pricing"
  | "source-conflict";

export interface RelevanceMapping {
  audience: string;
  reason: string;
  score: number;
  guidanceId?: string;
}

export interface SignalLink {
  label: string;
  url: string;
}

export interface Signal {
  id: string;
  title: string;
  platform: string;
  section: string;
  product: string;
  summary: string;
  details: string[];
  status: SignalStatus;
  evidence: EvidenceGrade;
  publishedAt?: string;
  verifiedAt: string;
  author?: string;
  sourceIds: string[];
  links: SignalLink[];
  tags: string[];
  hashtags?: string[];
  nextStep: string;
  relevance: RelevanceMapping[];
  protected: ProtectedClass[];
  conflict?: string;
  customerSafe: boolean;
}

export interface Workspace {
  version: 1;
  sources: Source[];
  deletedSourceIds: string[];
  guidance: Guidance[];
  pinnedSignalIds: string[];
  itemTags: Record<string, string[]>;
  collectedSignals: Signal[];
  latestCollectionIds: string[];
  digestSelectionIds: string[];
  digests: DigestDocument[];
}

export type DigestIntent = "brief" | "customer" | "learn" | "executive";
export type DigestDepth = "concise" | "standard" | "deep";

export interface DigestTheme {
  title: string;
  summary: string;
  itemIds: string[];
}

export interface DigestItem {
  title: string;
  why: string;
  status: string;
  itemIds: string[];
}

export interface DigestConnection {
  audience: string;
  reason: string;
  itemIds: string[];
}

export interface DigestReadingItem {
  itemId: string;
  reason: string;
}

export interface DigestDocument {
  schemaVersion: 1;
  id: string;
  title: string;
  generatedAt: string;
  provider: string;
  model: string;
  request: {
    intent: DigestIntent;
    depth: DigestDepth;
    audience: string;
    instructions: string;
    itemIds: string[];
  };
  executiveSummary: string;
  keyThemes: DigestTheme[];
  mustKnow: DigestItem[];
  customerConnections: DigestConnection[];
  questions: string[];
  readingOrder: DigestReadingItem[];
  caveats: string[];
}

export interface ArchiveRun {
  run: number;
  date: string;
  mode: string;
  window: {
    from: string;
    to: string;
  };
  sources: string[];
  items?: number;
  intent: string;
  output?: string;
  notes?: string;
}

export interface ArchiveBundle {
  schemaVersion: 1;
  generatedAt: string;
  coverage: {
    archiveStarts: string;
    digestGenerated: string;
    fabconResearchCutoff: string;
    lastPullDate: string;
  };
  counts: {
    fabconAnnouncements: number;
    digestIndexItems: number;
    normalizedSignals: number;
    sources: number;
    linkedInPeople: number;
    priorRuns: number;
  };
  sources: Source[];
  signals: Signal[];
  priorRuns: ArchiveRun[];
  fingerprints: Record<string, unknown>;
}

export interface SignalFilters {
  query: string;
  platform: string;
  section: string;
  audience: string;
  prioritySignal: string;
  hashtag: string;
  archiveScope: "current" | "all" | "archive";
  status: string;
  evidence: string;
  protectedOnly: boolean;
  customerSafeOnly: boolean;
}

export type SignalSort = "relevance" | "newest" | "title";

export type AppView =
  | "briefing"
  | "collect"
  | "digest"
  | "sources"
  | "priorities"
  | "about";
