import type {
  DigestConnection,
  DigestDepth,
  DigestDocument,
  DigestIntent,
  DigestItem,
  DigestReadingItem,
  DigestTheme,
} from "../types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isIntent(value: unknown): value is DigestIntent {
  return value === "brief" || value === "customer" || value === "learn" || value === "executive";
}

function isDepth(value: unknown): value is DigestDepth {
  return value === "concise" || value === "standard" || value === "deep";
}

function isTheme(value: unknown): value is DigestTheme {
  return isRecord(value) &&
    typeof value.title === "string" &&
    typeof value.summary === "string" &&
    isStringArray(value.itemIds) && value.itemIds.length > 0;
}

function isItem(value: unknown): value is DigestItem {
  return isRecord(value) &&
    typeof value.title === "string" &&
    typeof value.why === "string" &&
    typeof value.status === "string" &&
    isStringArray(value.itemIds) && value.itemIds.length > 0;
}

function isConnection(value: unknown): value is DigestConnection {
  return isRecord(value) &&
    typeof value.audience === "string" &&
    typeof value.reason === "string" &&
    isStringArray(value.itemIds) && value.itemIds.length > 0;
}

function isReadingItem(value: unknown): value is DigestReadingItem {
  return isRecord(value) &&
    typeof value.itemId === "string" &&
    typeof value.reason === "string";
}

export function importDigestDocument(
  text: string,
  expectedItemIds?: readonly string[],
): DigestDocument {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The selected digest is not valid JSON.");
  }
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" || !value.title.trim() ||
    typeof value.generatedAt !== "string" ||
    typeof value.provider !== "string" ||
    typeof value.model !== "string" ||
    typeof value.executiveSummary !== "string" || !value.executiveSummary.trim() ||
    !isRecord(value.request) ||
    !Array.isArray(value.keyThemes) || !value.keyThemes.every(isTheme) ||
    !Array.isArray(value.mustKnow) || !value.mustKnow.every(isItem) ||
    !Array.isArray(value.customerConnections) || !value.customerConnections.every(isConnection) ||
    !isStringArray(value.questions) ||
    !Array.isArray(value.readingOrder) || !value.readingOrder.every(isReadingItem) ||
    !isStringArray(value.caveats)
  ) {
    throw new Error(
      "The selected file is not a Strategic Signal digest document.",
    );
  }
  const request = value.request;
  if (
    !isIntent(request.intent) ||
    !isDepth(request.depth) ||
    typeof request.audience !== "string" ||
    typeof request.instructions !== "string" ||
    !isStringArray(request.itemIds) ||
    !request.itemIds.length ||
    new Set(request.itemIds).size !== request.itemIds.length ||
    Number.isNaN(Date.parse(value.generatedAt))
  ) {
    throw new Error("The digest contains invalid request metadata.");
  }
  const allowed = new Set(request.itemIds);
  const references = [
    ...value.keyThemes.flatMap((item) => item.itemIds),
    ...value.mustKnow.flatMap((item) => item.itemIds),
    ...value.customerConnections.flatMap((item) => item.itemIds),
    ...value.readingOrder.map((item) => item.itemId),
  ];
  if (references.some((id) => !allowed.has(id))) {
    throw new Error("The digest referenced an unselected item.");
  }
  if (expectedItemIds) {
    const expected = new Set(expectedItemIds);
    if (expected.size !== allowed.size || [...allowed].some((id) => !expected.has(id))) {
      throw new Error("The digest does not match the selected stories.");
    }
    if ([...expected].some((id) => !references.includes(id))) {
      throw new Error("The model omitted a selected story. Try generating the summary again.");
    }
  }
  return {
    schemaVersion: 1,
    id: value.id,
    title: value.title,
    generatedAt: value.generatedAt,
    provider: value.provider,
    model: value.model,
    request: {
      intent: request.intent,
      depth: request.depth,
      audience: request.audience,
      instructions: request.instructions,
      itemIds: request.itemIds,
    },
    executiveSummary: value.executiveSummary,
    keyThemes: value.keyThemes,
    mustKnow: value.mustKnow,
    customerConnections: value.customerConnections,
    questions: value.questions,
    readingOrder: value.readingOrder,
    caveats: value.caveats,
  };
}
