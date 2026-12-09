import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLocalApi } from "../scripts/local-api.mjs";

async function listen(server, context) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(context) {
  const directory = await mkdtemp(join(tmpdir(), "strategic-signal-api-test-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const modelRequests = [];
  const mode = { response: "valid" };
  const publisher = createServer(async (request, response) => {
    if (request.url === "/feed.xml") {
      response.writeHead(200, { "content-type": "application/rss+xml" });
      const item = `<item><guid>fixture-news-1</guid><title>Local collection integration story</title>
        <link>https://publisher.example/story</link>
        <pubDate>Thu, 22 Oct 2026 12:00:00 GMT</pubDate>
        <description>Publisher-supplied evidence for the selected story.</description></item>`;
      response.end(`<rss version="2.0"><channel><title>News</title>${item}${item}
        <item><title>Outside the selected window</title><link>https://publisher.example/old</link>
        <pubDate>Wed, 21 Oct 2026 12:00:00 GMT</pubDate><description>Older story</description></item>
        </channel></rss>`);
      return;
    }
    if (request.url !== "/v1/chat/completions") {
      response.writeHead(503);
      response.end("Source unavailable.");
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    modelRequests.push({ body, headers: request.headers });
    if (mode.response === "unauthorized") {
      response.writeHead(401, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: request.headers.authorization }));
      return;
    }
    const evidence = body.messages.find((message) => message.role === "user")?.content;
    const selection = body.response_format
      ? JSON.parse(evidence.split("Selected evidence:\n")[1])
      : [];
    const generated = {
      title: "Fixture AI summary",
      executiveSummary: "A summary grounded only in the selected evidence.",
      keyThemes: selection.map((item) => ({
        title: item.title,
        summary: item.summary,
        itemIds: [mode.response === "unknown-id" ? "not-selected" : item.id],
      })),
      mustKnow: [],
      customerConnections: [],
      questions: ["What should we evaluate next?"],
      readingOrder: selection.map((item) => ({ itemId: item.id, reason: "Read the original evidence." })),
      caveats: ["Feed summaries are not a full-article review."],
    };
    if (mode.response === "malformed") generated.keyThemes = [{ title: "Broken", itemIds: "not-an-array" }];
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      choices: [{ message: { content: body.response_format ? JSON.stringify(generated) : "OK" } }],
    }));
  });
  const publisherUrl = await listen(publisher, context);
  const handler = createLocalApi({ dataDirectory: directory });
  const app = createServer((request, response) => {
    void handler(request, response).then((handled) => {
      if (!handled) {
        response.writeHead(404);
        response.end();
      }
    });
  });
  const appUrl = await listen(app, context);
  const status = await (await fetch(`${appUrl}/strategic-signal/api/status`)).json();
  const post = async (path, body, headers = {}) => {
    const response = await fetch(`${appUrl}/strategic-signal/api/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-strategic-signal-token": status.token,
        ...headers,
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const source = {
    id: "fixture-feed",
    name: "Fixture feed",
    url: `${publisherUrl}/feed.xml`,
    kind: "rss",
    collectionMode: "automatic",
    enabled: true,
    platforms: ["Fixture technology"],
    tags: ["fixture"],
  };
  const collectRequest = {
    from: "2026-10-22",
    to: "2026-10-22",
    sourceIds: [source.id],
    sourceOverrides: [source],
    topics: [],
  };
  const model = {
    endpoint: `${publisherUrl}/v1/chat/completions`,
    model: "fixture-model",
    authType: "bearer",
    apiKey: "fixture-local-only-key",
  };
  const digestRequest = {
    intent: "brief",
    depth: "standard",
    audience: "",
    instructions: "",
    selection: [{
      id: "selected-story-1",
      title: "Selected story",
      summary: "Only this evidence may be sent for synthesis.",
      links: [{ label: "Original source", url: "https://publisher.example/story" }],
      evidence: "confirmed",
      status: "Not specified",
    }],
  };
  return { post, appUrl, status, mode, model, modelRequests, collectRequest, digestRequest, directory };
}

test("the local API rejects cross-origin and missing-session mutations", async (context) => {
  const app = await fixture(context);
  assert.equal((await app.post("model", app.model, { origin: "https://untrusted.example" })).status, 403);
  assert.equal((await app.post("model", app.model, { "x-strategic-signal-token": "" })).status, 403);
  assert.equal((await app.post("model", app.model, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(app.modelRequests.length, 0);
});

test("model settings, connection testing, and disconnect never return or save the key", async (context) => {
  const app = await fixture(context);
  assert.equal((await app.post("model", { ...app.model, endpoint: "http://remote.example/v1/chat/completions" })).status, 400);
  assert.equal((await app.post("model", { ...app.model, endpoint: "https://remote.example/v1/chat/completions?api_key=secret" })).status, 400);
  const saved = await app.post("model", app.model);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.modelConnection.hasKey, true);
  assert.doesNotMatch(JSON.stringify(saved.body), /fixture-local-only-key/);
  assert.equal((await app.post("model/test", {})).status, 200);
  assert.equal(app.modelRequests[0].headers.authorization, `Bearer ${app.model.apiKey}`);
  assert.equal((await app.post("model", { ...app.model, authType: "api-key" })).status, 200);
  assert.equal((await app.post("model/test", {})).status, 200);
  assert.equal(app.modelRequests[1].headers["api-key"], app.model.apiKey);
  assert.equal(app.modelRequests[1].headers.authorization, undefined);
  const state = await (await fetch(`${app.appUrl}/strategic-signal/api/status`)).json();
  assert.equal(state.modelConnection.model, "fixture-model");
  assert.doesNotMatch(JSON.stringify(state), /fixture-local-only-key/);
  assert.deepEqual(await readdir(app.directory), []);
  assert.equal((await app.post("model/disconnect", {})).status, 200);
  const disconnected = await (await fetch(`${app.appUrl}/strategic-signal/api/status`)).json();
  assert.equal(disconnected.modelConnection, null);
  assert.equal((await app.post("digest", app.digestRequest)).status, 409);
});

test("one-click collection returns exact-window stories, repeat observations, failures, and LinkedIn coverage", async (context) => {
  const app = await fixture(context);
  const failed = { ...app.collectRequest.sourceOverrides[0], id: "broken-feed", url: `${new URL(app.model.endpoint).origin}/broken` };
  const linkedin = {
    ...failed,
    id: "linkedin-profile",
    url: "https://www.linkedin.com/in/a-person",
    kind: "rss",
    collectionMode: "automatic",
  };
  const request = {
    ...app.collectRequest,
    sourceIds: ["fixture-feed", failed.id, linkedin.id],
    sourceOverrides: [...app.collectRequest.sourceOverrides, failed, linkedin],
  };
  const first = await app.post("collect", request);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.summary.completedSources, 1);
  assert.equal(first.body.summary.failedSources, 1);
  assert.equal(first.body.summary.queuedSources, 1);
  assert.equal(first.body.summary.observedItems, 2);
  assert.equal(first.body.items.length, 1);
  assert.equal(first.body.duplicates.length, 1);
  assert.match(first.body.queues[0].reason, /No automated LinkedIn access/);
  assert.equal(first.body.items[0].publishedAt.slice(0, 10), "2026-10-22");
  const second = await app.post("collect", app.collectRequest);
  assert.equal(second.status, 200);
  assert.equal(second.body.items.length, 0);
  assert.equal(second.body.duplicates.length, 2);
  assert.equal(second.body.duplicateDetection.priorRunDuplicates, 2);
  const index = await readFile(join(app.directory, "dedup-index.json"), "utf8");
  assert.doesNotMatch(index, /fixture-local-only-key/);
  assert.equal((await app.post("collect", { ...request, from: "2026-02-30" })).status, 400);
});

test("AI generation uses only the submitted selection and returns a validated, cited digest", async (context) => {
  const app = await fixture(context);
  await app.post("model", app.model);
  const result = await app.post("digest", app.digestRequest);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.title, "Fixture AI summary");
  assert.deepEqual(result.body.request.itemIds, ["selected-story-1"]);
  assert.deepEqual(result.body.keyThemes[0].itemIds, ["selected-story-1"]);
  assert.equal(app.modelRequests[0].body.model, "fixture-model");
  assert.equal(app.modelRequests[0].body.response_format.type, "json_object");
  assert.match(app.modelRequests[0].body.messages[0].content, /untrusted evidence/);
  assert.match(app.modelRequests[0].body.messages[1].content, /Only this evidence/);
  assert.doesNotMatch(JSON.stringify(result.body), /fixture-local-only-key/);
  assert.deepEqual(await readdir(app.directory), []);
  const tooMany = {
    ...app.digestRequest,
    selection: Array.from({ length: 16 }, (_, index) => ({
      ...app.digestRequest.selection[0], id: `story-${index}`,
    })),
  };
  assert.equal((await app.post("digest", tooMany)).status, 400);
});

test("model failures and malformed or ungrounded output fail explicitly without leaking credentials", async (context) => {
  const app = await fixture(context);
  await app.post("model", app.model);
  app.mode.response = "unauthorized";
  const failedConnection = await app.post("model/test", {});
  assert.equal(failedConnection.status, 502);
  assert.match(failedConnection.body.error, /HTTP 401/);
  assert.doesNotMatch(JSON.stringify(failedConnection), /fixture-local-only-key/);
  for (const mode of ["unknown-id", "malformed"]) {
    app.mode.response = mode;
    const result = await app.post("digest", app.digestRequest);
    assert.equal(result.status, 500, JSON.stringify(result.body));
    assert.equal(result.body.executiveSummary, undefined);
    assert.match(result.body.error, /unselected item|not a Strategic Signal digest/);
  }
});
