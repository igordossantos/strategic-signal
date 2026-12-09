import { spawn } from "node:child_process";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_BODY_BYTES = 512 * 1024;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validDate(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

async function readBody(request) {
  if (!request.headers["content-type"]?.startsWith("application/json")) {
    throw new ApiError(415, "The local API requires application/json.");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw new ApiError(413, "The request exceeds the 512 KB limit.");
    }
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiError(400, "The request is not valid JSON.");
  }
  if (!isRecord(value)) throw new ApiError(400, "Expected a JSON object.");
  return value;
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

function runScript(name, args, environment = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [join(projectRoot, "scripts", name), ...args], {
      cwd: projectRoot,
      env: { ...process.env, ...environment },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    let outputBytes = 0;
    let failure;
    const timer = setTimeout(() => {
      failure = new Error("The operation timed out. Narrow the sources or try again.");
      child.kill();
    }, name === "collect.mjs" ? 900_000 : 190_000);
    const capture = (chunk, isError) => {
      outputBytes += chunk.length;
      if (outputBytes > 256 * 1024) {
        failure = new Error("The operation exceeded its diagnostic output limit.");
        child.kill();
      } else if (isError) {
        stderr += chunk.toString();
      }
    };
    child.stdout.on("data", (chunk) => capture(chunk, false));
    child.stderr.on("data", (chunk) => capture(chunk, true));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) return reject(failure);
      if (code !== 0 && !(name === "collect.mjs" && code === 2)) {
        const detail = stderr.match(/(?:^|\n)(?:Error|TypeError): ([^\r\n]+)/)?.[1];
        const safeDetail = environment.STRATEGIC_SIGNAL_MODEL_KEY
          ? detail?.replaceAll(environment.STRATEGIC_SIGNAL_MODEL_KEY, "[redacted]")
          : detail;
        return reject(new Error(safeDetail || `${name} failed with exit code ${code}.`));
      }
      resolvePromise();
    });
  });
}

async function runWithFiles(script, request, args = [], environment = {}) {
  const directory = await mkdtemp(join(tmpdir(), "strategic-signal-"));
  const input = join(directory, "request.json");
  const output = join(directory, "result.json");
  try {
    await writeFile(input, JSON.stringify(request), { mode: 0o600 });
    await runScript(script, ["--request", input, "--output", output, ...args], environment);
    return JSON.parse(await readFile(output, "utf8"));
  } finally {
    await rm(input, { force: true });
    await rm(output, { force: true });
    await rmdir(directory);
  }
}

function collectionRequest(value) {
  if (!validDate(value.from) || !validDate(value.to) || value.from > value.to) {
    throw new ApiError(400, "Choose a valid inclusive start and end date.");
  }
  if (
    !Array.isArray(value.sourceIds) ||
    value.sourceIds.length < 1 ||
    value.sourceIds.length > 100 ||
    !value.sourceIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 200) ||
    !Array.isArray(value.sourceOverrides) ||
    !value.sourceOverrides.every((source) =>
      isRecord(source) &&
      typeof source.id === "string" &&
      typeof source.name === "string" &&
      typeof source.url === "string" &&
      ["rss", "blog", "documentation", "linkedin", "manual"].includes(source.kind),
    )
  ) {
    throw new ApiError(400, "Select valid sources before gathering news.");
  }
  if (
    !Array.isArray(value.topics) ||
    value.topics.length > 30 ||
    !value.topics.every((topic) => typeof topic === "string" && topic.length <= 150)
  ) {
    throw new ApiError(400, "Topics must contain at most 30 short phrases.");
  }
  return {
    id: `collection-${randomUUID()}`,
    from: value.from,
    to: value.to,
    sourceIds: [...new Set(value.sourceIds)],
    sourceOverrides: value.sourceOverrides,
    topics: value.topics,
  };
}

function modelConnection(value, current) {
  let endpoint;
  try {
    endpoint = new URL(String(value.endpoint ?? "").trim());
  } catch {
    throw new ApiError(400, "Enter a valid chat completions URL.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    (endpoint.protocol !== "https:" && !(loopback && endpoint.protocol === "http:")) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.hash ||
    [...endpoint.searchParams.keys()].some((key) => /^(?:api[-_]?key|key|token|access_token)$/i.test(key))
  ) {
    throw new ApiError(400, "Use HTTPS (or loopback HTTP), with the API key only in its dedicated field.");
  }
  if (/\/v1\/?$/.test(endpoint.pathname)) {
    endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/chat/completions`;
  }
  if (!endpoint.pathname.endsWith("/chat/completions")) {
    throw new ApiError(400, "Use the full /chat/completions URL, including any required API version.");
  }
  const model = typeof value.model === "string" ? value.model.trim() : "";
  if (!model || model.length > 200) {
    throw new ApiError(400, "Enter the model or deployment name (up to 200 characters).");
  }
  if (!["bearer", "api-key", "none"].includes(value.authType)) {
    throw new ApiError(400, "Choose a supported API authentication method.");
  }
  if (value.authType === "none" && !loopback) {
    throw new ApiError(400, "Keyless connections are limited to local loopback models.");
  }
  const sameConnection =
    current?.endpoint === endpoint.toString() && current?.authType === value.authType;
  const apiKey = typeof value.apiKey === "string" && value.apiKey.trim()
    ? value.apiKey.trim()
    : sameConnection ? current.apiKey : "";
  if (
    (value.authType !== "none" && !apiKey) ||
    apiKey.length > 4096 ||
    /[\r\n]/.test(apiKey)
  ) {
    throw new ApiError(400, "Enter an API key for this connection.");
  }
  return {
    endpoint: endpoint.toString(),
    model,
    authType: value.authType,
    apiKey: value.authType === "none" ? "" : apiKey,
  };
}

function publicConnection(connection) {
  if (!connection) return null;
  const { endpoint, model, authType, apiKey } = connection;
  return { endpoint, model, authType, hasKey: Boolean(apiKey) };
}

export function createLocalApi({ dataDirectory = join(projectRoot, ".local"), fetchImpl = fetch } = {}) {
  const token = randomBytes(32).toString("hex");
  let connection = null;
  let collecting = false;
  let generating = false;

  return async function handleLocalApi(request, response) {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    const prefix = "/strategic-signal/api/";
    if (!path.startsWith(prefix)) return false;
    try {
      const host = request.headers.host ?? "";
      if (
        !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host) ||
        (request.headers.origin && request.headers.origin !== `http://${host}`) ||
        (request.headers["sec-fetch-site"] &&
          !["same-origin", "none"].includes(request.headers["sec-fetch-site"]))
      ) {
        throw new ApiError(403, "The private local API only accepts same-origin loopback requests.");
      }
      const route = path.slice(prefix.length);
      if (request.method === "GET" && route === "status") {
        sendJson(response, 200, { version: 1, token, modelConnection: publicConnection(connection) });
        return true;
      }
      if (request.method !== "POST") throw new ApiError(405, "Use POST for this local operation.");
      const supplied = Buffer.from(String(request.headers["x-strategic-signal-token"] ?? ""));
      const expected = Buffer.from(token);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        throw new ApiError(403, "The local session expired. Refresh the page before trying again.");
      }
      const body = await readBody(request);
      if (route === "model") {
        connection = modelConnection(body, connection);
        sendJson(response, 200, { modelConnection: publicConnection(connection) });
      } else if (route === "model/disconnect") {
        connection = null;
        sendJson(response, 200, { disconnected: true });
      } else if (route === "model/test") {
        if (!connection) throw new ApiError(409, "Save a model connection first.");
        const snapshot = connection;
        const result = await fetchImpl(snapshot.endpoint, {
          method: "POST",
          redirect: "error",
          headers: {
            "content-type": "application/json",
            ...(snapshot.authType === "bearer" ? { authorization: `Bearer ${snapshot.apiKey}` } : {}),
            ...(snapshot.authType === "api-key" ? { "api-key": snapshot.apiKey } : {}),
          },
          body: JSON.stringify({
            model: snapshot.model,
            messages: [{ role: "user", content: "Reply with OK to test this model connection." }],
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!result.ok) throw new ApiError(502, `Model connection failed (HTTP ${result.status}). Check the endpoint, model, key, and quota.`);
        const completion = await result.json();
        if (
          typeof completion.choices?.[0]?.message?.content !== "string" ||
          !completion.choices[0].message.content.trim()
        ) {
          throw new ApiError(502, "The endpoint did not return a Chat Completions response.");
        }
        sendJson(response, 200, { message: "The model connection responded successfully." });
      } else if (route === "collect") {
        if (collecting) throw new ApiError(409, "A collection is already running. Wait for it to finish.");
        const selected = collectionRequest(body);
        collecting = true;
        try {
          await mkdir(dataDirectory, { recursive: true });
          const result = await runWithFiles("collect.mjs", selected, [
            "--dedup-index", join(dataDirectory, "dedup-index.json"),
          ]);
          sendJson(response, 200, result);
        } finally {
          collecting = false;
        }
      } else if (route === "digest") {
        if (!connection) throw new ApiError(409, "Configure your model connection before generating an AI summary.");
        if (generating) throw new ApiError(409, "An AI summary is already being generated.");
        if (
          !Array.isArray(body.selection) ||
          body.selection.length < 1 ||
          body.selection.length > 15 ||
          !body.selection.every((item) =>
            isRecord(item) &&
            typeof item.id === "string" &&
            typeof item.title === "string" &&
            typeof item.summary === "string",
          ) ||
          new Set(body.selection.map((item) => item.id)).size !== body.selection.length ||
          !["brief", "customer", "learn", "executive"].includes(body.intent) ||
          !["concise", "standard", "deep"].includes(body.depth) ||
          typeof body.audience !== "string" ||
          body.audience.length > 300 ||
          typeof body.instructions !== "string" ||
          body.instructions.length > 4000
        ) {
          throw new ApiError(400, "Choose 1-15 distinct stories and valid summary settings.");
        }
        const snapshot = connection;
        generating = true;
        try {
          const result = await runWithFiles("build-digest.mjs", {
            ...body,
            id: `digest-${randomUUID()}`,
          }, [], {
            STRATEGIC_SIGNAL_MODEL_ENDPOINT: snapshot.endpoint,
            STRATEGIC_SIGNAL_MODEL_KEY: snapshot.apiKey,
            STRATEGIC_SIGNAL_MODEL_NAME: snapshot.model,
            STRATEGIC_SIGNAL_MODEL_AUTH: snapshot.authType,
          });
          sendJson(response, 200, result);
        } finally {
          generating = false;
        }
      } else {
        throw new ApiError(404, "This local API route does not exist.");
      }
    } catch (error) {
      let message = error instanceof Error ? error.message : "The local operation failed.";
      if (connection?.apiKey) message = message.replaceAll(connection.apiKey, "[redacted]");
      sendJson(response, error instanceof ApiError ? error.status : 500, { error: message });
    }
    return true;
  };
}
