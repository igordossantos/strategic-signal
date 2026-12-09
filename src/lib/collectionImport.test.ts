import { describe, expect, it } from "vitest";
import { seedSignals, seedSources } from "../data/seed";
import { importCollectionResult } from "./collectionImport";
import { importDigestDocument } from "./digestImport";

describe("collection result centralization", () => {
  it("imports new items and skips existing titles and reported duplicates", () => {
    const result = importCollectionResult(
      JSON.stringify({
        schemaVersion: 1,
        runId: "collection-test",
        createdAt: "2026-10-15T12:00:00Z",
        summary: { duplicates: 1 },
        items: [
          {
            id: "fabric-updates-rss:new-item",
            sourceId: "fabric-updates-rss",
            sourceName: "Microsoft Fabric Updates",
            title: "A genuinely new collected item",
            url: "https://example.com/new?utm_source=test",
            publishedAt: "2026-10-15T10:00:00Z",
            summary: "A complete summary for a new item.",
            topics: ["agents"],
            duplicateStatus: "new",
          },
          {
            id: "fabric-updates-rss:existing",
            sourceId: "fabric-updates-rss",
            title: seedSignals[0].title,
            url: "https://example.com/existing",
            publishedAt: "2026-10-15T10:00:00Z",
            summary: "Already centralized.",
            duplicateStatus: "new",
          },
        ],
        duplicates: [{ id: "duplicate" }],
      }),
      seedSources,
      seedSignals,
    );

    expect(result.importedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.duplicateCount).toBe(1);
    expect(result.signals[0]?.tags).toContain("collected-run");
    expect(result.signals[0]?.links[0]?.url).toBe(
      "https://example.com/new",
    );
  });

  it("rejects non-run JSON", () => {
    expect(() =>
      importCollectionResult("{}", seedSources, seedSignals),
    ).toThrow(/not a Strategic Signal run result/i);
  });

  it("keeps archive and prior-run observations reviewable without duplicating saved stories", () => {
    const result = importCollectionResult(JSON.stringify({
      schemaVersion: 1,
      runId: "repeat-collection",
      items: [],
      duplicates: [
        {
          id: "previously-collected",
          title: seedSignals[0].title,
          sourceId: "fabric-updates-rss",
          url: "https://example.com/existing",
          summary: "An existing story.",
          duplicateStatus: "archive",
        },
        {
          id: "never-imported-before",
          title: "Observed previously but not yet in this workspace",
          sourceId: "fabric-updates-rss",
          url: "https://example.com/previous",
          summary: "Available for selection despite a prior-run fingerprint.",
          duplicateStatus: "prior-run",
        },
      ],
    }), seedSources, seedSignals, { includePreviouslySeen: true });
    expect(result.importedCount).toBe(1);
    expect(result.reviewIds).toContain(seedSignals[0].id);
    expect(result.reviewIds).toContain(result.signals[0]?.id);
  });

  it("preserves title-only news with an explicit missing-summary notice and excludes unsafe source links", () => {
    const result = importCollectionResult(JSON.stringify({
      schemaVersion: 1,
      runId: "title-only",
      items: [
        { title: "Title-only story", sourceId: "fabric-updates-rss", url: "https://example.com/title" },
        { title: "Unsafe URL", sourceId: "fabric-updates-rss", url: "javascript:alert(1)", summary: "Invalid source" },
      ],
    }), seedSources, []);
    expect(result.signals).toHaveLength(1);
    expect(result.signals[0]?.summary).toMatch(/publisher supplied no summary/i);
    expect(result.skippedCount).toBe(1);
  });
});

describe("AI digest import", () => {
  const validDocument = {
    schemaVersion: 1,
    id: "digest-validation",
    title: "Validated digest",
    generatedAt: "2026-10-22T12:00:00Z",
    provider: "Configured model",
    model: "test-model",
    request: { intent: "brief", depth: "standard", audience: "", instructions: "", itemIds: ["item-1"] },
    executiveSummary: "Summary",
    keyThemes: [{ title: "Theme", summary: "Evidence", itemIds: ["item-1"] }],
    mustKnow: [],
    customerConnections: [],
    questions: [],
    readingOrder: [],
    caveats: [],
  };

  it("rejects malformed nested fields and unselected source references", () => {
    expect(() => importDigestDocument(JSON.stringify({
      ...validDocument,
      keyThemes: [{ title: "Broken", itemIds: "item-1" }],
    }))).toThrow(/not a Strategic Signal digest/i);
    expect(() => importDigestDocument(JSON.stringify({
      ...validDocument,
      readingOrder: [{ itemId: "unselected", reason: "Invalid" }],
    }))).toThrow(/unselected item/i);
  });

  it("verifies the exact selection and rejects omitted stories", () => {
    expect(() => importDigestDocument(JSON.stringify(validDocument), ["different-item"])).toThrow(/does not match/i);
    expect(() => importDigestDocument(JSON.stringify({
      ...validDocument, keyThemes: [],
    }), ["item-1"])).toThrow(/omitted a selected story/i);
    expect(importDigestDocument(JSON.stringify(validDocument), ["item-1"]).title).toBe("Validated digest");
  });

  it("validates a structured digest document", () => {
    const digest = importDigestDocument(
      JSON.stringify({
        schemaVersion: 1,
        id: "digest-test",
        title: "Test digest",
        generatedAt: "2026-10-15T12:00:00Z",
        provider: "Azure OpenAI",
        model: "gpt-5",
        request: {
          intent: "brief",
          depth: "standard",
          audience: "",
          instructions: "",
          itemIds: ["item-1"],
        },
        executiveSummary: "Summary",
        keyThemes: [],
        mustKnow: [],
        customerConnections: [],
        questions: [],
        readingOrder: [],
        caveats: [],
      }),
    );

    expect(digest.id).toBe("digest-test");
  });
});
