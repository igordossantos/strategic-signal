import { beforeEach, describe, expect, it } from "vitest";
import { seedGuidance, seedSources } from "../data/seed";
import type { Workspace } from "../types";
import { loadWorkspace, parseWorkspace, saveWorkspace } from "./workspace";

const workspace: Workspace = {
  version: 1,
  sources: seedSources,
  deletedSourceIds: [],
  guidance: seedGuidance,
  pinnedSignalIds: ["policies-in-fabric"],
  itemTags: {
    "policies-in-fabric": ["customer-priority"],
  },
  collectedSignals: [],
  latestCollectionIds: [],
  digestSelectionIds: [],
  digests: [],
};

describe("workspace persistence", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    const localStorage = {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      removeItem: (key: string) => {
        values.delete(key);
      },
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage },
    });
  });

  it("round trips a valid workspace", () => {
    saveWorkspace(workspace);
    const loaded = loadWorkspace({
      version: 1,
      sources: [],
      deletedSourceIds: [],
      guidance: [],
      pinnedSignalIds: [],
      itemTags: {},
      collectedSignals: [],
      latestCollectionIds: [],
      digestSelectionIds: [],
      digests: [],
    });

    expect(loaded.warning).toBeUndefined();
    expect(loaded.workspace.pinnedSignalIds).toEqual(["policies-in-fabric"]);
    expect(loaded.workspace.sources.length).toBe(seedSources.length);
  });

  it("rejects malformed imports instead of accepting partial data", () => {
    expect(() =>
      parseWorkspace(
        JSON.stringify({
          version: 1,
          sources: [{ id: "broken" }],
          guidance: [],
          pinnedSignalIds: [],
        }),
      ),
    ).toThrow(/invalid source/i);
  });

  it("migrates legacy workspaces without personal hashtags", () => {
    const legacyGuidance = seedGuidance.map(
      ({ lensHashtag: _lensHashtag, ...item }) => item,
    );
    const migrated = parseWorkspace(
      JSON.stringify({
        version: 1,
        sources: seedSources,
        guidance: legacyGuidance,
        pinnedSignalIds: [],
      }),
    );

    expect(migrated.itemTags).toEqual({});
    expect(migrated.deletedSourceIds).toEqual([]);
    expect(migrated.collectedSignals).toEqual([]);
    expect(migrated.latestCollectionIds).toEqual([]);
    expect(migrated.digestSelectionIds).toEqual([]);
    expect(migrated.digests).toEqual([]);
    expect(migrated.guidance.every((item) => item.lensHashtag)).toBe(true);
  });

  it("surfaces corrupt saved data and uses the supplied fallback", () => {
    window.localStorage.setItem(
      "strategic-signal-workspace-v1",
      "{not-json",
    );
    const loaded = loadWorkspace(workspace);

    expect(loaded.warning).toMatch(/could not be loaded/i);
    expect(loaded.workspace).toBe(workspace);
  });

  it("persists the latest collection and selected stories across reloads", () => {
    const latest = { ...workspace, latestCollectionIds: ["story-1", "story-2"], digestSelectionIds: ["story-2"] };
    saveWorkspace(latest);
    expect(loadWorkspace(workspace).workspace.latestCollectionIds).toEqual(["story-1", "story-2"]);
    expect(loadWorkspace(workspace).workspace.digestSelectionIds).toEqual(["story-2"]);
    expect(parseWorkspace(JSON.stringify(latest)).latestCollectionIds).toEqual(latest.latestCollectionIds);
  });

  it("rejects invalid latest collections and malformed saved digests", () => {
    expect(() => parseWorkspace(JSON.stringify({ ...workspace, latestCollectionIds: [5] }))).toThrow(/latest collection/i);
    expect(() => parseWorkspace(JSON.stringify({ ...workspace, digests: [{ schemaVersion: 1, title: "Incomplete" }] }))).toThrow(/not a Strategic Signal digest/i);
  });
});
