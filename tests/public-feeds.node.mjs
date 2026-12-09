import assert from "node:assert/strict";
import { test } from "node:test";
import { isLinkedInUrl, readPublishedFeed } from "../scripts/public-feeds.mjs";

const rss = '<?xml version="1.0"?><rss version="2.0"><channel><title>Fixture</title></channel></rss>';

test("public feed discovery follows only publisher-advertised feed links", async () => {
  const requested = [];
  const feed = await readPublishedFeed({ url: "https://publisher.example/blog" }, async (url, options) => {
    requested.push(url.toString());
    assert.equal(options.redirect, "manual");
    return new Response(requested.length === 1
      ? '<html><head><link href="/news.xml?a=1&amp;b=2" type="application/atom+xml" rel="alternate"></head></html>'
      : rss);
  });
  assert.deepEqual(requested, [
    "https://publisher.example/blog",
    "https://publisher.example/news.xml?a=1&b=2",
  ]);
  assert.equal(feed.xml, rss);
});

test("unsupported websites remain explicit manual queues, not empty successful feeds", async () => {
  const result = await readPublishedFeed({ url: "https://publisher.example" }, async () =>
    new Response("<html><title>No feed advertised</title></html>"),
  );
  assert.match(result.queueReason, /No publisher-advertised/);
  assert.equal(result.xml, undefined);
});

test("LinkedIn hosts and redirects are never fetched automatically", async () => {
  for (const url of [
    "https://linkedin.com/in/person",
    "https://www.linkedin.com/posts/person",
    "https://lnkd.in/example",
  ]) {
    assert.equal(isLinkedInUrl(url), true);
    let calls = 0;
    await assert.rejects(readPublishedFeed({ url }, async () => {
      calls += 1;
      return new Response(rss);
    }), /LinkedIn is not fetched automatically/);
    assert.equal(calls, 0);
  }
  assert.equal(isLinkedInUrl("https://notlinkedin.com/"), false);
  let calls = 0;
  await assert.rejects(readPublishedFeed({ url: "https://publisher.example/feed" }, async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { location: "https://www.linkedin.com/in/person" } });
  }), /LinkedIn is not fetched automatically/);
  assert.equal(calls, 1);
});

test("feed discovery rejects HTTP failures, non-feed responses, credentials, and oversized feeds", async () => {
  await assert.rejects(
    readPublishedFeed({ url: "https://publisher.example" }, async () => new Response(null, { status: 503 })),
    /HTTP 503/,
  );
  await assert.rejects(
    readPublishedFeed({ url: "https://user:password@publisher.example" }, async () => new Response(rss)),
    /without credentials/,
  );
  await assert.rejects(
    readPublishedFeed({ url: "file:///private.txt" }, async () => new Response(rss)),
    /HTTP\(S\)/,
  );
  await assert.rejects(
    readPublishedFeed({ url: "https://publisher.example" }, async () => new Response("x".repeat(3 * 1024 * 1024 + 1))),
    /3 MB/,
  );
});
