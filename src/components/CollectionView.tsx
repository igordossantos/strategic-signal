import {
  Archive,
  Check,
  CircleAlert,
  Clipboard,
  Clock3,
  CloudDownload,
  CodeXml,
  Database,
  ExternalLink,
  FileJson,
  Filter,
  Globe2,
  MessageSquareText,
  MousePointerClick,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Trash2,
} from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { formatDate, uniqueSorted } from "../lib/signals";
import { downloadText } from "../lib/workspace";
import { importCollectionResult } from "../lib/collectionImport";
import { gatherNews, type CollectionRunResult, type LocalServiceState } from "../lib/localApi";
import {
  fetchCollectionRuns,
  fetchWorkflowJobs,
  type WorkflowJob,
  type WorkflowRun,
} from "../lib/githubRuns";
import type { ArchiveBundle, Signal, Source } from "../types";
import { SourceEditorModal } from "./SourceEditorModal";
import { ManualStoryForm } from "./ManualStoryForm";
import { NewsWorkflowSteps } from "./NewsWorkflowSteps";
import { Badge, Button } from "./ui";

interface CollectionViewProps {
  archive: ArchiveBundle | null;
  sources: Source[];
  centralizedSignals: Signal[];
  existingSignals: Signal[];
  latestCollectionIds: string[];
  localService: LocalServiceState;
  onSourcesChange: (sources: Source[]) => void;
  onImportSignals: (signals: Signal[], reviewIds?: string[]) => void;
  onNotify: (message: string, tone?: "success" | "error") => void;
}

interface CollectionRequest {
  id: string;
  createdAt: string;
  from: string;
  to: string;
  sourceIds: string[];
  sourceOverrides: Source[];
  topics: string[];
  topicMode: "everything" | "topics";
  archiveCandidates: number;
  status: "prepared";
}

const HISTORY_KEY = "strategic-signal-collection-runs-v1";
const actionsUrl =
  "https://github.com/igordossantos/strategic-signal/actions/workflows/collect.yml";

function loadHistory(): { runs: CollectionRequest[]; error?: string } {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return { runs: [] };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error("Collection history has an invalid shape.");
    }
    return { runs: parsed };
  } catch (error) {
    return {
      runs: [],
      error:
        error instanceof Error ? error.message : "Collection history failed.",
    };
  }
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function startOfMonth(): string {
  const now = new Date();
  return isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)));
}

function daysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return isoDate(date);
}

function collectionMode(
  source: Source,
): "automatic" | "browser-assisted" | "reference" {
  if (source.collectionMode) return source.collectionMode;
  if (source.kind === "rss") return "automatic";
  if (source.kind === "linkedin") return "browser-assisted";
  return "reference";
}

function canonicalSourceUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return value;
  }
}

function powerShellQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function runStatusLabel(run: WorkflowRun): string {
  if (run.status !== "completed") {
    return run.status === "in_progress" ? "Running" : "Queued";
  }
  if (run.conclusion === "success") return "Succeeded";
  if (run.conclusion === "cancelled") return "Cancelled";
  return run.conclusion ? "Failed" : "Completed";
}

function runTone(run: WorkflowRun): string {
  if (run.status !== "completed") return "accent";
  return run.conclusion === "success" ? "success" : "danger";
}

function formatTimestamp(value: string | null): string {
  if (!value) return "Not started";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function durationText(start: string | null, end: string): string {
  if (!start) return "Waiting";
  const milliseconds =
    new Date(end).getTime() - new Date(start).getTime();
  if (milliseconds < 0 || Number.isNaN(milliseconds)) return "Unknown";
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function CollectionView({
  archive,
  sources,
  centralizedSignals,
  existingSignals,
  latestCollectionIds,
  localService,
  onSourcesChange,
  onImportSignals,
  onNotify,
}: CollectionViewProps) {
  const [from, setFrom] = useState(startOfMonth);
  const [to, setTo] = useState(() => isoDate(new Date()));
  const [topics, setTopics] = useState("");
  const [topicMode, setTopicMode] = useState<"everything" | "topics">(
    "everything",
  );
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState("");
  const [mode, setMode] = useState("");
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const [prepared, setPrepared] = useState<CollectionRequest | null>(null);
  const [initialHistory] = useState(loadHistory);
  const [history, setHistory] = useState<CollectionRequest[]>(
    initialHistory.runs,
  );
  const [formError, setFormError] = useState("");
  const [editorSource, setEditorSource] = useState<
    Source | null | undefined
  >(undefined);
  const [remoteRuns, setRemoteRuns] = useState<WorkflowRun[]>([]);
  const [activeJobs, setActiveJobs] = useState<WorkflowJob[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [showRemoteRuns, setShowRemoteRuns] = useState(false);
  const [gathering, setGathering] = useState(false);
  const [localRun, setLocalRun] = useState<CollectionRunResult | null>(null);
  const [newlySaved, setNewlySaved] = useState(0);
  const [runsError, setRunsError] = useState("");
  const [runsCheckedAt, setRunsCheckedAt] = useState<string | null>(null);
  const [rateLimitRemaining, setRateLimitRemaining] = useState<number | null>(
    null,
  );
  const resultInput = useRef<HTMLInputElement>(null);

  const collectionSources = useMemo(() => {
    const byUrl = new Map<string, Source>();
    for (const source of sources) {
      const key = canonicalSourceUrl(source.url);
      const existing = byUrl.get(key);
      if (!existing || (!existing.collectionMode && source.collectionMode)) {
        byUrl.set(key, source);
      }
    }
    return [...byUrl.values()];
  }, [sources]);

  useEffect(() => {
    if (!initialHistory.error) return;
    onNotify(
      `Collection history could not be loaded. ${initialHistory.error}`,
      "error",
    );
  }, [initialHistory.error, onNotify]);

  const refreshRuns = useCallback(
    async (showLoading = false): Promise<void> => {
      if (showLoading) setRunsLoading(true);
      try {
        const result = await fetchCollectionRuns();
        setRemoteRuns(result.runs);
        setRateLimitRemaining(result.rateLimitRemaining);
        const activeRun = result.runs.find(
          (run) => run.status === "queued" || run.status === "in_progress",
        );
        setActiveJobs(
          activeRun ? await fetchWorkflowJobs(activeRun.id) : [],
        );
        setRunsError("");
        setRunsCheckedAt(new Date().toISOString());
      } catch (error) {
        setRunsError(
          error instanceof Error
            ? error.message
            : "Run status could not be loaded.",
        );
      } finally {
        setRunsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!showRemoteRuns) return;
    // External workflow state is synchronized on mount and at a bounded interval.
    // oxlint-disable-next-line react/set-state-in-effect
    void refreshRuns();
    const timer = window.setInterval(() => {
      void refreshRuns();
    }, 90_000);
    return () => window.clearInterval(timer);
  }, [refreshRuns, showRemoteRuns]);

  const selectedIds = useMemo(
    () =>
      selection ??
      new Set(
        collectionSources
          .filter(
            (source) => source.enabled,
          )
          .map((source) => source.id),
      ),
    [collectionSources, selection],
  );

  const platforms = useMemo(
    () => uniqueSorted(collectionSources.flatMap((source) => source.platforms)),
    [collectionSources],
  );

  const shownSources = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return collectionSources
      .filter(
        (source) => !platform || source.platforms.includes(platform),
      )
      .filter(
        (source) => !mode || collectionMode(source) === mode,
      )
      .filter((source) => {
        if (!normalized) return true;
        return [
          source.name,
          source.url,
          source.kind,
          ...source.platforms,
          ...source.tags,
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(normalized);
      })
      .sort((a, b) => {
        const modeOrder = {
          automatic: 0,
          "browser-assisted": 1,
          reference: 2,
        };
        return (
          modeOrder[collectionMode(a)] -
            modeOrder[collectionMode(b)] || a.name.localeCompare(b.name)
        );
      });
  }, [collectionSources, mode, platform, query]);

  const selectedSources = useMemo(
    () =>
      collectionSources.filter((source) => selectedIds.has(source.id)),
    [collectionSources, selectedIds],
  );
  const archiveCandidates = useMemo(() => {
    if (!archive || !from || !to) return [];
    return archive.signals.filter((signal) => {
      const date = signal.publishedAt ?? signal.verifiedAt;
      return date >= from && date <= to;
    });
  }, [archive, from, to]);
  const sourceCounts = {
    automatic: selectedSources.filter(
      (source) => collectionMode(source) === "automatic",
    ).length,
    browser: selectedSources.filter(
      (source) => collectionMode(source) === "browser-assisted",
    ).length,
    reference: selectedSources.filter(
      (source) => collectionMode(source) === "reference",
    ).length,
  };
  const latestPrepared = history[0];
  const correlatedRun = latestPrepared
    ? remoteRuns.find((run) => run.displayTitle.includes(latestPrepared.id))
    : undefined;

  function updateSelection(id: string): void {
    setSelection(() => {
      const next = new Set(selectedIds);
      if (selectedIds.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAutomatic(): void {
    setSelection(
      new Set(
        collectionSources
          .filter((source) => collectionMode(source) === "automatic")
          .map((source) => source.id),
      ),
    );
  }

  function selectShown(): void {
    setSelection(
      new Set([...selectedIds, ...shownSources.map((source) => source.id)]),
    );
  }

  function selectAll(): void {
    setSelection(new Set(collectionSources.map((source) => source.id)));
  }

  function clearSelection(): void {
    setSelection(new Set());
  }

  function applyPreset(preset: "7" | "30" | "month" | "since-last"): void {
    setTo(isoDate(new Date()));
    if (preset === "7") setFrom(daysAgo(6));
    if (preset === "30") setFrom(daysAgo(29));
    if (preset === "month") setFrom(startOfMonth());
    if (preset === "since-last") {
      setFrom(archive?.coverage.lastPullDate ?? startOfMonth());
    }
  }

  function buildRequest(): CollectionRequest {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      throw new Error("Choose a valid start and end date.");
    }
    if (from > to) {
      throw new Error("The start date must be on or before the end date.");
    }
    if (!selectedIds.size) {
      throw new Error("Select at least one source or person.");
    }
    if (topicMode === "topics" && !topics.split(",").some((item) => item.trim())) {
      throw new Error("Enter at least one topic, or choose Everything.");
    }
    return {
      id: `collection-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      from,
      to,
      sourceIds: [...selectedIds],
      sourceOverrides: selectedSources,
      topics:
        topicMode === "everything"
          ? []
          : topics
              .split(",")
              .map((item) => item.trim())
              .filter(Boolean),
      topicMode,
      archiveCandidates: archiveCandidates.length,
      status: "prepared",
    };
  }

  function prepareRun(): void {
    try {
      const request = buildRequest();
      if (commandFor(request).length > 25_000) {
        throw new Error("This request exceeds the GitHub command size limit. Choose fewer sources or use Gather news locally.");
      }
      const nextHistory = [request, ...history].slice(0, 20);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory));
      setHistory(nextHistory);
      setPrepared(request);
      setFormError("");
      onNotify("Collection run prepared.", "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Browser storage failed.";
      setFormError(message);
      onNotify(`Collection run could not be saved. ${message}`, "error");
    }
  }

  async function gatherRun(event: FormEvent): Promise<void> {
    event.preventDefault();
    setFormError("");
    if (localService.status !== "ready") {
      setFormError(localService.status === "unavailable" ? localService.reason : "The local runtime is still connecting.");
      return;
    }
    try {
      const request = buildRequest();
      setGathering(true);
      const run = await gatherNews(localService, request);
      const imported = importCollectionResult(JSON.stringify(run), sources, existingSignals, {
        includePreviouslySeen: true,
      });
      onImportSignals(imported.signals, imported.reviewIds);
      setLocalRun(run);
      setNewlySaved(imported.importedCount);
      onNotify(
        `${imported.reviewIds.length} stories ready to review. ${run.summary.failedSources} failed and ${run.summary.queuedSources} manual sources. Duplicate observations were merged, not hidden.`,
        run.summary.failedSources ? "error" : "success",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "News collection failed.";
      setFormError(message);
      onNotify(message, "error");
    } finally {
      setGathering(false);
    }
  }

  function commandFor(request: CollectionRequest): string {
    return [
      "gh workflow run collect.yml",
      "--repo igordossantos/strategic-signal",
      `-f request_id=${powerShellQuote(request.id)}`,
      `-f from=${powerShellQuote(request.from)}`,
      `-f to=${powerShellQuote(request.to)}`,
      `-f source_ids=${powerShellQuote(request.sourceIds.join(","))}`,
      `-f topics=${powerShellQuote(request.topics.join(","))}`,
      ...(request.sourceOverrides.length
        ? [
            `-f source_overrides=${powerShellQuote(
              JSON.stringify(request.sourceOverrides.map((source) => ({
                id: source.id,
                name: source.name,
                url: source.url,
                kind: source.kind,
                collectionMode: collectionMode(source),
                enabled: source.enabled,
                platforms: source.platforms,
                tags: source.tags,
              }))),
            )}`,
          ]
        : []),
    ].join(" ");
  }

  function saveSource(next: Source): void {
    const exists = sources.some((source) => source.id === next.id);
    onSourcesChange(
      exists
        ? sources.map((source) => (source.id === next.id ? next : source))
        : [...sources, next],
    );
    setEditorSource(undefined);
    if (!exists) {
      setSelection(new Set([...selectedIds, next.id]));
    }
    onNotify(exists ? "Source updated." : "Source added and selected.", "success");
  }

  function removeSource(source: Source): void {
    if (
      !window.confirm(
        `Remove “${source.name}” from this browser workspace and collection selection?`,
      )
    ) {
      return;
    }
    const sourceUrl = canonicalSourceUrl(source.url);
    const removedIds = sources
      .filter((item) => canonicalSourceUrl(item.url) === sourceUrl)
      .map((item) => item.id);
    onSourcesChange(
      sources.filter((item) => canonicalSourceUrl(item.url) !== sourceUrl),
    );
    setSelection(
      new Set(
        [...selectedIds].filter((sourceId) => !removedIds.includes(sourceId)),
      ),
    );
    onNotify("Source removed.", "success");
  }

  async function copyCommand(): Promise<void> {
    if (!prepared) return;
    try {
      await navigator.clipboard.writeText(commandFor(prepared));
      onNotify("GitHub Actions command copied.", "success");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Clipboard access failed.";
      onNotify(`Could not copy the run command. ${message}`, "error");
    }
  }

  function downloadRequest(): void {
    if (!prepared) return;
    downloadText(
      `${prepared.id}.json`,
      `${JSON.stringify(prepared, null, 2)}\n`,
      "application/json;charset=utf-8",
    );
    onNotify("Collection request downloaded.", "success");
  }

  function downloadArchiveWindow(): void {
    if (!archive) return;
    downloadText(
      `strategic-signal-archive-${from}-to-${to}.json`,
      `${JSON.stringify(
        {
          schemaVersion: 1,
          createdAt: new Date().toISOString(),
          window: { from, to },
          datePolicy:
            "Uses publication date when available; otherwise uses the prior research verification date.",
          items: archiveCandidates,
        },
        null,
        2,
      )}\n`,
      "application/json;charset=utf-8",
    );
    onNotify(
      `${archiveCandidates.length} reusable archive candidates downloaded without a new collection run.`,
      "success",
    );
  }

  async function importRunResult(
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const result = importCollectionResult(
        await file.text(),
        sources,
        existingSignals,
      );
      onImportSignals(result.signals, result.reviewIds);
      onNotify(
        `Centralized ${result.importedCount} new items from ${result.runId}. ${result.skippedCount} existing or invalid items and ${result.duplicateCount} reported duplicates were not imported.`,
        "success",
      );
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : "Collection result import failed.",
        "error",
      );
    }
  }

  return (
    <main className="page-shell collection-page" id="main-content">
      <section className="page-heading collection-heading">
        <div>
          <p className="eyebrow">Collection studio</p>
          <h1>Your sources. One click. All available news.</h1>
          <p>
            Gather published feeds directly into your private workspace, select
            the stories you want, and generate an AI summary. Manual sources and
            feed-retention limits stay visible.
          </p>
        </div>
        <div className="news-workflow-actions">
          <Button type="submit" form="collection-form" variant="primary" disabled={gathering || localService.status === "checking"}>
            <RefreshCw size={17} className={gathering ? "status-refreshing" : ""} aria-hidden="true" />
            {gathering ? "Gathering news..." : "Gather news"}
          </Button>
          <a className="button button-secondary button-normal" href="#digest">Select stories ({latestCollectionIds.length})</a>
        </div>
      </section>
      <NewsWorkflowSteps step={1} />
      {localService.status === "unavailable" ? (
        <div className="form-error" role="alert">{localService.reason} Start with <code>npm run dev</code> and open the local URL. Optional GitHub workflows remain below.</div>
      ) : null}
      {formError ? <p className="form-error" role="alert">{formError}</p> : null}

      <section className="metric-strip" aria-label="Reusable archive summary">
        <div className="metric-card">
          <span>Reusable signals</span>
          <strong>{archive?.counts.normalizedSignals ?? "—"}</strong>
          <small>Normalized from both prior projects</small>
        </div>
        <div className="metric-card">
          <span>FabCon announcements</span>
          <strong>{archive?.counts.fabconAnnouncements ?? "—"}</strong>
          <small>Rich summaries and citations</small>
        </div>
        <div className="metric-card">
          <span>LinkedIn people</span>
          <strong>{archive?.counts.linkedInPeople ?? "—"}</strong>
          <small>Recovered from the curated roster</small>
        </div>
        <div className="metric-card">
          <span>Centralized items</span>
          <strong>{centralizedSignals.length}</strong>
          <small>Saved directly from collection and notes</small>
        </div>
      </section>

      {gathering ? (
        <section className="local-run-panel" role="status">
          <RefreshCw className="status-refreshing" size={22} aria-hidden="true" />
          <h2>Gathering your selected sources</h2>
          <p>Fetching public feeds and checking blog pages for publisher-advertised feeds. LinkedIn is not accessed. This can take a few minutes.</p>
        </section>
      ) : null}
      {localRun ? (
        <section className="local-run-panel" aria-labelledby="local-run-title" aria-live="polite">
          <div className="news-workflow-actions">
            <h2 id="local-run-title">{localRun.summary.failedSources || localRun.summary.queuedSources ? "Collection finished with coverage gaps" : "Collection complete"}</h2>
            <a className="button button-primary button-normal" href="#digest">Select stories ({latestCollectionIds.length})</a>
          </div>
          <p>{latestCollectionIds.length} distinct stories ready to review; {newlySaved} newly saved. Previously seen stories remain available instead of disappearing behind duplicate detection.</p>
          <p>{localRun.coverageNote}</p>
          <ul className="collection-coverage-list">
            {localRun.sources.map((result) => (
              <li key={result.sourceId}>
                <div>
                  <strong>{sources.find((source) => source.id === result.sourceId)?.name ?? result.sourceId}</strong>
                  <Badge tone={result.status === "failed" ? "danger" : result.status === "queued" ? "neutral" : "success"}>
                    {result.status === "completed" ? `${result.items} feed entries` : result.status === "queued" ? "Manual coverage" : "Failed"}
                  </Badge>
                </div>
                {result.error ? <p className="coverage-error">{result.error}</p> : null}
                {localRun.queues.filter((queue) => queue.sourceId === result.sourceId).map((queue) => <p key={queue.sourceId}>{queue.reason}</p>)}
                {localRun.issues.filter((issue) => issue.sourceId === result.sourceId && issue.severity !== "error").map((issue, index) => <p key={`${issue.sourceId}-${index}`}>{issue.message}</p>)}
              </li>
            ))}
          </ul>
          {!latestCollectionIds.length ? <p>No usable stories were returned for this window. Adjust the dates, check failed sources, or add permitted notes below.</p> : null}
        </section>
      ) : null}

      <details className="optional-workflows" onToggle={(event) => setShowRemoteRuns(event.currentTarget.open)}>
        <summary>Optional GitHub Actions collection and artifact import</summary>
        <section
        className="run-status-panel"
        aria-labelledby="run-status-title"
        aria-live="polite"
      >
        <div className="run-status-heading">
          <div>
            <p className="eyebrow">Execution status</p>
            <h2 id="run-status-title">Collection workflow runs</h2>
            <p>
              Live status comes from the public GitHub Actions API. Running
              workflows refresh automatically every 90 seconds.
            </p>
          </div>
          <div className="run-status-actions">
            <input
              ref={resultInput}
              className="sr-only"
              type="file"
              accept="application/json,.json"
              onChange={(event) => void importRunResult(event)}
            />
            <span>
              {runsCheckedAt
                ? `Checked ${formatTimestamp(runsCheckedAt)}`
                : "Not checked yet"}
              {rateLimitRemaining != null
                ? ` · ${rateLimitRemaining} API requests left`
                : ""}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="small"
              onClick={() => resultInput.current?.click()}
            >
              <FileJson size={15} aria-hidden="true" />
              Import result
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="small"
              disabled={runsLoading}
              onClick={() => void refreshRuns(true)}
            >
              <RefreshCw
                size={15}
                className={runsLoading ? "status-refreshing" : ""}
                aria-hidden="true"
              />
              Refresh status
            </Button>
          </div>
        </div>

        {runsError ? (
          <div className="run-status-error" role="alert">
            <CircleAlert size={18} aria-hidden="true" />
            <p>{runsError}</p>
          </div>
        ) : null}

        {latestPrepared && !correlatedRun ? (
          <div className="prepared-not-dispatched">
            <Clock3 size={18} aria-hidden="true" />
            <div>
              <strong>Prepared locally, but no matching GitHub run yet</strong>
              <p>
                Request <code>{latestPrepared.id}</code> is ready. Copy its
                command or finish Run workflow in GitHub to start remote
                execution.
              </p>
            </div>
          </div>
        ) : null}

        {remoteRuns.length ? (
          <div className="remote-run-list">
            {remoteRuns.slice(0, 6).map((run) => {
              const jobs =
                run.status === "queued" || run.status === "in_progress"
                  ? activeJobs
                  : [];
              const completedSteps = jobs.flatMap((job) => job.steps).filter(
                (step) => step.status === "completed",
              ).length;
              const totalSteps = jobs.flatMap((job) => job.steps).length;
              return (
                <article className="remote-run-card" key={run.id}>
                  <div
                    className={`run-state-dot run-state-${run.status === "completed" ? run.conclusion : run.status}`}
                    aria-hidden="true"
                  />
                  <div className="remote-run-content">
                    <div className="remote-run-title">
                      <div>
                        <strong>{run.displayTitle}</strong>
                        <span>
                          Run #{run.id} · attempt {run.attempt}
                        </span>
                      </div>
                      <Badge tone={runTone(run)}>{runStatusLabel(run)}</Badge>
                    </div>
                    <div className="remote-run-meta">
                      <span>Started {formatTimestamp(run.startedAt)}</span>
                      <span>
                        Duration{" "}
                        {durationText(
                          run.startedAt,
                          run.status === "completed"
                            ? run.updatedAt
                            : (runsCheckedAt ?? run.updatedAt),
                        )}
                      </span>
                      {run.conclusion === "success" ? (
                        <span>Result artifact available</span>
                      ) : null}
                    </div>
                    {totalSteps ? (
                      <div className="run-progress">
                        <div>
                          <span
                            style={{
                              width: `${Math.round(
                                (completedSteps / totalSteps) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                        <small>
                          {completedSteps} of {totalSteps} steps complete
                        </small>
                      </div>
                    ) : null}
                  </div>
                  <a
                    className="button button-quiet button-small"
                    href={run.url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    View run
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </article>
              );
            })}
          </div>
        ) : !runsLoading && !runsError ? (
          <div className="run-status-empty">
            <Play size={19} aria-hidden="true" />
            <p>No remote collection runs were found.</p>
          </div>
        ) : null}
      </section>
      </details>

      <div className="info-banner collection-archive-banner">
        <Archive size={20} aria-hidden="true" />
        <div>
          <strong>Archive-first collection is active</strong>
          <p>
            The imported archive starts {archive?.coverage.archiveStarts ?? "—"},
            contains the FabCon research through{" "}
            {formatDate(archive?.coverage.fabconResearchCutoff)}, and retains the
            previous digest's deduplication fingerprints.
          </p>
        </div>
      </div>

      <form id="collection-form" className="collection-layout" onSubmit={(event) => void gatherRun(event)}>
        <div className="collection-main">
          <section className="collection-panel" aria-labelledby="date-window-title">
            <div className="collection-panel-heading">
              <div className="step-number">01</div>
              <div>
                <p className="eyebrow">When</p>
                <h2 id="date-window-title">Set the collection window</h2>
              </div>
            </div>
            <div className="date-presets">
              <button type="button" onClick={() => applyPreset("7")}>
                Last 7 days
              </button>
              <button type="button" onClick={() => applyPreset("30")}>
                Last 30 days
              </button>
              <button type="button" onClick={() => applyPreset("month")}>
                This month
              </button>
              <button type="button" onClick={() => applyPreset("since-last")}>
                Since last pull
              </button>
            </div>
            <div className="date-range-fields">
              <label className="form-field">
                <span>From date</span>
                <input
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                  required
                />
              </label>
              <span className="date-range-arrow" aria-hidden="true">
                →
              </span>
              <label className="form-field">
                <span>To date</span>
                <input
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  required
                />
              </label>
            </div>
          </section>

          <section className="collection-panel" aria-labelledby="topic-title">
            <div className="collection-panel-heading">
              <div className="step-number">02</div>
              <div>
                <p className="eyebrow">What</p>
                <h2 id="topic-title">Describe what to look for</h2>
              </div>
            </div>
            <div
              className="collection-topic-mode"
              role="radiogroup"
              aria-label="What to collect"
            >
              <label>
                <input
                  type="radio"
                  name="topic-mode"
                  value="everything"
                  checked={topicMode === "everything"}
                  onChange={() => setTopicMode("everything")}
                />
                <span>
                  <strong>Everything</strong>
                  <small>
                    Collect every available feed entry in this window, without
                    topic filtering. LinkedIn and unsupported sources stay manual.
                  </small>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  name="topic-mode"
                  value="topics"
                  checked={topicMode === "topics"}
                  onChange={() => setTopicMode("topics")}
                />
                <span>
                  <strong>Specific topics</strong>
                  <small>
                    Apply an additional keyword filter inside the selected
                    sources.
                  </small>
                </span>
              </label>
            </div>
            {topicMode === "topics" ? (
              <label className="form-field collection-topic-input">
                <span>Topics or technologies</span>
                <input
                  value={topics}
                  onChange={(event) => setTopics(event.target.value)}
                  placeholder="agents, governance, data products, SQL, security"
                />
                <small>Separate topics with commas.</small>
              </label>
            ) : (
              <div className="everything-mode-note">
                <Check size={17} aria-hidden="true" />
                <p>
                  No content keyword filter will be sent. Source technology
                  tags provide context, not a filter. Feed retention can limit
                  historical coverage.
                </p>
              </div>
            )}
          </section>

          <section className="collection-panel" aria-labelledby="sources-title">
            <div className="collection-panel-heading">
              <div className="step-number">03</div>
              <div>
                <p className="eyebrow">Who and where</p>
                <h2 id="sources-title">Choose sources and people</h2>
              </div>
            </div>

            <div className="collection-source-toolbar">
              <label className="search-field">
                <Search size={17} aria-hidden="true" />
                <span className="sr-only">Search collection sources</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search people, sources, platforms, or tags"
                />
              </label>
              <label className="select-field">
                <span>Technology</span>
                <select
                  value={platform}
                  onChange={(event) => setPlatform(event.target.value)}
                >
                  <option value="">All technologies</option>
                  {platforms.map((item) => (
                    <option value={item} key={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-field">
                <span>Collection mode</span>
                <select
                  value={mode}
                  onChange={(event) => setMode(event.target.value)}
                >
                  <option value="">All modes</option>
                  <option value="automatic">Automatic feeds</option>
                  <option value="browser-assisted">LinkedIn / permitted notes</option>
                  <option value="reference">Reference / manual</option>
                </select>
              </label>
            </div>

            <div className="collection-select-actions">
              <Button
                type="button"
                variant="primary"
                size="small"
                onClick={() => setEditorSource(null)}
              >
                <Plus size={15} aria-hidden="true" />
                Add source
              </Button>
              <Button type="button" variant="quiet" size="small" onClick={selectAll}>
                <Check size={15} aria-hidden="true" />
                Select all
              </Button>
              <Button type="button" variant="quiet" size="small" onClick={selectAutomatic}>
                <Rss size={15} aria-hidden="true" />
                Automatic feeds
              </Button>
              <Button type="button" variant="quiet" size="small" onClick={selectShown}>
                <Check size={15} aria-hidden="true" />
                Select shown
              </Button>
              <Button type="button" variant="quiet" size="small" onClick={clearSelection}>
                Clear
              </Button>
            </div>

            <div className="collection-source-list">
              {shownSources.map((source) => {
                const sourceMode = collectionMode(source);
                const Icon =
                  source.kind === "rss"
                    ? Rss
                    : source.kind === "linkedin"
                      ? MessageSquareText
                      : source.kind === "documentation"
                        ? CodeXml
                        : Globe2;
                const selectorId = `collect-source-${source.id}`;
                const coverage = uniqueSorted([
                  ...source.platforms,
                  ...source.tags.filter((tag) => tag !== "linkedin"),
                ]).slice(0, 4);
                return (
                  <div className="collection-source-row" key={source.id}>
                    <input
                      id={selectorId}
                      type="checkbox"
                      checked={selectedIds.has(source.id)}
                      onChange={() => updateSelection(source.id)}
                    />
                    <label
                      className="collection-source-main"
                      htmlFor={selectorId}
                    >
                    <span className="source-check" aria-hidden="true">
                      <Check size={13} />
                    </span>
                    <span className="collection-source-icon" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <span className="collection-source-name">
                      <strong>{source.name}</strong>
                      <small>
                        {coverage.join(" · ") || "General technology"}
                      </small>
                    </span>
                    </label>
                    <Badge
                      tone={
                        sourceMode === "automatic"
                          ? "success"
                          : sourceMode === "browser-assisted"
                            ? "accent"
                            : "neutral"
                      }
                    >
                      {sourceMode === "automatic"
                        ? "Automatic"
                        : sourceMode === "browser-assisted"
                          ? "Permitted notes"
                          : "Feed discovery / manual"}
                    </Badge>
                    <div className="collection-source-actions">
                      <Button
                        type="button"
                        variant="quiet"
                        size="icon"
                        aria-label={`Edit ${source.name}`}
                        onClick={() => setEditorSource(source)}
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="quiet"
                        size="icon"
                        aria-label={`Delete ${source.name}`}
                        onClick={() => removeSource(source)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="collection-summary">
          <div className="collection-summary-card">
            <p className="eyebrow">Run summary</p>
            <h2>
              {formatDate(from)} <span>→</span> {formatDate(to)}
            </h2>
            <dl>
              <div>
                <dt>Selected</dt>
                <dd>{selectedSources.length}</dd>
              </div>
              <div>
                <dt>Automatic feeds</dt>
                <dd>{sourceCounts.automatic}</dd>
              </div>
              <div>
                <dt>LinkedIn / manual notes</dt>
                <dd>{sourceCounts.browser}</dd>
              </div>
              <div>
                <dt>Reference sources</dt>
                <dd>{sourceCounts.reference}</dd>
              </div>
              <div>
                <dt>Content</dt>
                <dd>
                  {topicMode === "everything"
                    ? "Everything"
                    : `${topics
                        .split(",")
                        .map((item) => item.trim())
                        .filter(Boolean).length} topics`}
                </dd>
              </div>
              <div>
                <dt>Archive candidates</dt>
                <dd>{archiveCandidates.length}</dd>
              </div>
            </dl>
            <div className="archive-reuse-callout">
              <Database size={18} aria-hidden="true" />
              <p>
                Existing records are matched by canonical URL and title before
                a result is marked new.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="reuse-archive-button"
              disabled={!archiveCandidates.length}
              onClick={downloadArchiveWindow}
            >
              <Archive size={16} aria-hidden="true" />
              Reuse {archiveCandidates.length} archive candidates
            </Button>
            <Button type="submit" variant="primary" className="prepare-run-button" disabled={gathering || localService.status === "checking"}>
              <RefreshCw size={17} className={gathering ? "status-refreshing" : ""} aria-hidden="true" />
              {gathering ? "Gathering news..." : "Gather news"}
            </Button>
            <details className="optional-workflows">
              <summary>Advanced: prepare a GitHub workflow instead</summary>
              <Button type="button" variant="secondary" size="small" onClick={prepareRun}>
                <Filter size={15} aria-hidden="true" />Prepare collection run
              </Button>
            </details>
          </div>

          <div className="collection-mode-guide">
            <div>
              <Rss size={17} aria-hidden="true" />
              <p>
                <strong>Automatic</strong>
                RSS and Atom feeds load directly through the local app.
              </p>
            </div>
            <div>
              <MousePointerClick size={17} aria-hidden="true" />
              <p>
                <strong>LinkedIn notes</strong>
                Your own notes or permitted content only. No automated access.
              </p>
            </div>
            <div>
              <Globe2 size={17} aria-hidden="true" />
              <p>
                <strong>Reference</strong>
                Blog feeds are discovered when advertised; other sources stay manual.
              </p>
            </div>
          </div>
        </aside>
      </form>
      <ManualStoryForm
        sources={collectionSources}
        signals={existingSignals}
        onAdd={(signals, reviewIds) => onImportSignals(signals, [...latestCollectionIds, ...reviewIds])}
        onNotify={onNotify}
      />

      {prepared ? (
        <section className="prepared-run" aria-labelledby="prepared-run-title">
          <div className="prepared-run-heading">
            <div className="prepared-run-icon" aria-hidden="true">
              <CloudDownload size={22} />
            </div>
            <div>
              <p className="eyebrow">Ready to run</p>
              <h2 id="prepared-run-title">
                Collection request prepared
              </h2>
              <p>
                GitHub Actions will fetch automatic feeds and return one JSON
                artifact. LinkedIn and unsupported sources are preserved
                as an explicit queue in the same result.
              </p>
            </div>
          </div>
          <pre>
            <code>{commandFor(prepared)}</code>
          </pre>
          <div className="prepared-run-actions">
            <Button type="button" variant="secondary" onClick={() => void copyCommand()}>
              <Clipboard size={16} aria-hidden="true" />
              Copy command
            </Button>
            <Button type="button" variant="secondary" onClick={downloadRequest}>
              <FileJson size={16} aria-hidden="true" />
              Download request
            </Button>
            <a
              className="button button-primary button-normal"
              href={actionsUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              <Play size={16} aria-hidden="true" />
              Open GitHub Actions
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </section>
      ) : null}

      {history.length ? (
        <section className="collection-history" aria-labelledby="run-history-title">
          <div className="section-heading">
            <p className="eyebrow">Local history</p>
            <h2 id="run-history-title">Prepared collection runs</h2>
          </div>
          <div className="history-list">
            {history.slice(0, 6).map((run) => (
              <article key={run.id}>
                <div className="history-icon" aria-hidden="true">
                  <Clock3 size={18} />
                </div>
                <div>
                  <strong>
                    {formatDate(run.from)} → {formatDate(run.to)}
                  </strong>
                  <span>
                    {run.sourceIds.length} sources ·{" "}
                    {run.topicMode === "everything" || !run.topics.length
                      ? "everything"
                      : run.topics.join(", ")}
                  </span>
                </div>
                <Badge tone="neutral">{run.status}</Badge>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <div className="method-card collection-safety-note">
        <CircleAlert size={19} aria-hidden="true" />
        <div>
          <strong>Coverage remains explicit</strong>
          <p>
            A date-window run covers entries still published in supported feeds,
            not guaranteed complete source histories. LinkedIn notes are manual
            and do not imply complete profile coverage. Automated LinkedIn
            collection requires appropriate approved API access.
          </p>
        </div>
      </div>

      {editorSource !== undefined ? (
        <SourceEditorModal
          key={editorSource?.id ?? "new-collection-source"}
          source={editorSource}
          sources={sources}
          onSave={saveSource}
          onClose={() => setEditorSource(undefined)}
        />
      ) : null}
    </main>
  );
}
