import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedSignals } from "../data/seed";
import { discoverLocalService, gatherNews, generateSummary, saveModelConnection, type LocalSession } from "./localApi";

const session: LocalSession = { status: "ready", token: "local-session-token", modelConnection: null };
const request = { from: "2026-10-22", to: "2026-10-22", sourceIds: ["feed-1"], sourceOverrides: [], topics: [] };
const run = {
  schemaVersion: 1,
  runId: "test-run",
  createdAt: "2026-10-22T12:00:00Z",
  coverageNote: "Only entries still available in this feed.",
  request: { from: request.from, to: request.to, sourceIds: request.sourceIds },
  summary: { selectedSources: 1, completedSources: 1, queuedSources: 0, failedSources: 0, observedItems: 0, newItems: 0, duplicates: 0 },
  sources: [{ sourceId: "feed-1", status: "completed", items: 0 }],
  queues: [],
  issues: [],
  items: [],
  duplicates: [],
};

describe("private local workflow client", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { hostname: "127.0.0.1" } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("does not contact the local API from the published static site", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { location: { hostname: "igordossantos.github.io" } });
    expect((await discoverLocalService()).status).toBe("unavailable");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends keys only to the local connection endpoint and retains only public metadata", async () => {
    const metadata = { endpoint: "https://model.example/v1/chat/completions", model: "chosen-model", authType: "bearer", hasKey: true };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ modelConnection: metadata })));
    vi.stubGlobal("fetch", fetchMock);
    const connected = await saveModelConnection(session, {
      endpoint: metadata.endpoint, model: metadata.model, authType: "bearer", apiKey: "fixture-key",
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/api\/model$/);
    expect(options.headers["x-strategic-signal-token"]).toBe(session.token);
    expect(JSON.parse(options.body).apiKey).toBe("fixture-key");
    expect(JSON.stringify(connected)).not.toContain("fixture-key");
  });

  it("accepts exact collection results and rejects changed windows, sources, and invalid counts", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(run))));
    expect((await gatherNews(session, request)).runId).toBe("test-run");
    for (const invalid of [
      { ...run, request: { ...run.request, from: "2026-10-21" } },
      { ...run, request: { ...run.request, sourceIds: ["different-feed"] } },
      { ...run, summary: { ...run.summary, newItems: -1 } },
    ]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(invalid))));
      await expect(gatherNews(session, request)).rejects.toThrow(/invalid|does not match/i);
    }
  });

  it("surfaces local operation failures rather than inventing results", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "A source failed explicitly." }), { status: 500 })));
    await expect(gatherNews(session, request)).rejects.toThrow("A source failed explicitly.");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network error")));
    await expect(gatherNews(session, request)).rejects.toThrow(/could not be reached/i);
  });

  it("sends exactly the selected stories and validates the generated selection", async () => {
    const selected = seedSignals[0];
    const digest = {
      schemaVersion: 1,
      id: "generated-digest",
      title: "Selected news summary",
      generatedAt: "2026-10-22T12:00:00Z",
      provider: "Configured model",
      model: "chosen-model",
      request: { intent: "brief", depth: "standard", audience: "", instructions: "", itemIds: [selected.id] },
      executiveSummary: "Evidence-grounded summary.",
      keyThemes: [],
      mustKnow: [],
      customerConnections: [],
      questions: [],
      readingOrder: [{ itemId: selected.id, reason: "Read the source." }],
      caveats: [],
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(digest)));
    vi.stubGlobal("fetch", fetchMock);
    const result = await generateSummary(session, { intent: "brief", depth: "standard", audience: "", instructions: "", selection: [selected] });
    expect(result.request.itemIds).toEqual([selected.id]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).selection).toEqual([selected]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ...digest, request: { ...digest.request, itemIds: ["unselected"] }, readingOrder: [],
    }))));
    await expect(generateSummary(session, { intent: "brief", depth: "standard", audience: "", instructions: "", selection: [selected] })).rejects.toThrow(/does not match/i);
  });
});
