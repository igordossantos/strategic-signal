import type { DigestDepth, DigestDocument, DigestIntent, Signal, Source } from "../types";
import { importDigestDocument } from "./digestImport";

export type ModelAuthType = "bearer" | "api-key" | "none";

export interface ModelConnection {
  endpoint: string;
  model: string;
  authType: ModelAuthType;
  hasKey: boolean;
}

export interface LocalSession {
  status: "ready";
  token: string;
  modelConnection: ModelConnection | null;
}

export type LocalServiceState =
  | { status: "checking" }
  | { status: "unavailable"; reason: string }
  | LocalSession;

export interface ModelConnectionInput {
  endpoint: string;
  model: string;
  authType: ModelAuthType;
  apiKey: string;
}

export interface CollectionSourceResult {
  sourceId: string;
  status: "completed" | "queued" | "failed";
  items: number;
  error?: string;
  feedUrl?: string;
  availableFrom?: string | null;
}

export interface CollectionRunResult {
  schemaVersion: 1;
  runId: string;
  createdAt: string;
  request: { from: string; to: string; sourceIds: string[] };
  coverageNote: string;
  summary: {
    selectedSources: number;
    completedSources: number;
    queuedSources: number;
    failedSources: number;
    observedItems: number;
    newItems: number;
    duplicates: number;
  };
  sources: CollectionSourceResult[];
  queues: Array<{ sourceId: string; sourceName: string; url: string; reason: string }>;
  issues: Array<{ sourceId: string; severity: string; message: string }>;
  items: unknown[];
  duplicates: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAuthType(value: unknown): value is ModelAuthType {
  return value === "bearer" || value === "api-key" || value === "none";
}

function isModelConnection(value: unknown): value is ModelConnection {
  return isRecord(value) &&
    typeof value.endpoint === "string" &&
    typeof value.model === "string" &&
    isAuthType(value.authType) &&
    typeof value.hasKey === "boolean";
}

const apiBase = `${import.meta.env.BASE_URL}api/`;

export async function discoverLocalService(): Promise<LocalServiceState> {
  if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) {
    return {
      status: "unavailable",
      reason: "This is the static website. Run the local app to gather news and configure a private model connection.",
    };
  }
  const response = await fetch(`${apiBase}status`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`The private local runtime is unavailable (HTTP ${response.status}). Start the app with npm run dev.`);
  }
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.token !== "string" ||
    !(value.modelConnection === null || isModelConnection(value.modelConnection))
  ) {
    throw new Error("This server does not provide the Strategic Signal local API.");
  }
  return { status: "ready", token: value.token, modelConnection: value.modelConnection };
}

async function postLocal(
  session: LocalSession,
  path: string,
  body: object,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-strategic-signal-token": session.token,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("The local service could not be reached. Check that the app is still running; the operation may not have completed.");
  }
  const value: unknown = await response.json();
  if (!response.ok) {
    throw new Error(
      isRecord(value) && typeof value.error === "string"
        ? value.error
        : `The local operation failed (HTTP ${response.status}).`,
    );
  }
  return value;
}

export async function saveModelConnection(
  session: LocalSession,
  input: ModelConnectionInput,
): Promise<LocalSession> {
  const value = await postLocal(session, "model", input);
  if (!isRecord(value) || !isModelConnection(value.modelConnection)) {
    throw new Error("The local service returned invalid model connection metadata.");
  }
  return { ...session, modelConnection: value.modelConnection };
}

export async function disconnectModel(session: LocalSession): Promise<LocalSession> {
  await postLocal(session, "model/disconnect", {});
  return { ...session, modelConnection: null };
}

export async function testModelConnection(session: LocalSession): Promise<string> {
  const value = await postLocal(session, "model/test", {});
  if (!isRecord(value) || typeof value.message !== "string") {
    throw new Error("The model test returned an invalid response.");
  }
  return value.message;
}

function isSourceResult(value: unknown): value is CollectionSourceResult {
  return isRecord(value) &&
    typeof value.sourceId === "string" &&
    (value.status === "completed" || value.status === "queued" || value.status === "failed") &&
    typeof value.items === "number" &&
    (value.error === undefined || typeof value.error === "string") &&
    (value.feedUrl === undefined || typeof value.feedUrl === "string") &&
    (value.availableFrom === undefined || value.availableFrom === null || typeof value.availableFrom === "string");
}

function isQueue(value: unknown): value is CollectionRunResult["queues"][number] {
  return isRecord(value) &&
    typeof value.sourceId === "string" &&
    typeof value.sourceName === "string" &&
    typeof value.url === "string" &&
    typeof value.reason === "string";
}

function isIssue(value: unknown): value is CollectionRunResult["issues"][number] {
  return isRecord(value) &&
    typeof value.sourceId === "string" &&
    typeof value.severity === "string" &&
    typeof value.message === "string";
}

export async function gatherNews(
  session: LocalSession,
  request: { from: string; to: string; sourceIds: string[]; sourceOverrides: Source[]; topics: string[] },
): Promise<CollectionRunResult> {
  const value = await postLocal(session, "collect", request);
  if (
    !isRecord(value) || value.schemaVersion !== 1 ||
    typeof value.runId !== "string" || typeof value.createdAt !== "string" ||
    typeof value.coverageNote !== "string" ||
    !isRecord(value.request) ||
    value.request.from !== request.from || value.request.to !== request.to ||
    !Array.isArray(value.request.sourceIds) ||
    !value.request.sourceIds.every((id) => typeof id === "string") ||
    !isRecord(value.summary) ||
    !Array.isArray(value.sources) || !value.sources.every(isSourceResult) ||
    !Array.isArray(value.queues) || !value.queues.every(isQueue) ||
    !Array.isArray(value.issues) || !value.issues.every(isIssue) ||
    !Array.isArray(value.items) || !Array.isArray(value.duplicates)
  ) {
    throw new Error("The local collector returned an invalid result.");
  }
  const returnedSourceIds = new Set(value.request.sourceIds);
  if (
    returnedSourceIds.size !== new Set(request.sourceIds).size ||
    request.sourceIds.some((id) => !returnedSourceIds.has(id))
  ) {
    throw new Error("The collector result does not match the selected sources.");
  }
  const summary = value.summary;
  const fields = ["selectedSources", "completedSources", "queuedSources", "failedSources", "observedItems", "newItems", "duplicates"];
  if (!fields.every((field) => typeof summary[field] === "number" && Number.isInteger(summary[field]) && Number(summary[field]) >= 0)) {
    throw new Error("The collector returned invalid source counts.");
  }
  return {
    schemaVersion: 1,
    runId: value.runId,
    createdAt: value.createdAt,
    request: { from: request.from, to: request.to, sourceIds: request.sourceIds },
    coverageNote: value.coverageNote,
    summary: {
      selectedSources: Number(summary.selectedSources),
      completedSources: Number(summary.completedSources),
      queuedSources: Number(summary.queuedSources),
      failedSources: Number(summary.failedSources),
      observedItems: Number(summary.observedItems),
      newItems: Number(summary.newItems),
      duplicates: Number(summary.duplicates),
    },
    sources: value.sources,
    queues: value.queues,
    issues: value.issues,
    items: value.items,
    duplicates: value.duplicates,
  };
}

export async function generateSummary(
  session: LocalSession,
  request: {
    intent: DigestIntent;
    depth: DigestDepth;
    audience: string;
    instructions: string;
    selection: Signal[];
  },
): Promise<DigestDocument> {
  const value = await postLocal(session, "digest", request);
  return importDigestDocument(JSON.stringify(value), request.selection.map((item) => item.id));
}
