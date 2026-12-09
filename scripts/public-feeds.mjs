const MAX_FEED_BYTES = 3 * 1024 * 1024;

export function isLinkedInUrl(value) {
  const hostname = new URL(value).hostname.toLowerCase();
  return (
    hostname === "linkedin.com" ||
    hostname.endsWith(".linkedin.com") ||
    hostname === "lnkd.in" ||
    hostname.endsWith(".lnkd.in")
  );
}

async function fetchPublicPage(value, fetchImpl) {
  let url = new URL(value);
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      throw new Error("Sources must use HTTP(S) URLs without credentials.");
    }
    if (isLinkedInUrl(url)) {
      throw new Error(
        "LinkedIn is not fetched automatically. Use your own notes, permitted content, or an approved API.",
      );
    }
    const response = await fetchImpl(url, {
      headers: {
        "user-agent":
          "StrategicSignal/1.8 (+https://github.com/igordossantos/strategic-signal)",
        accept:
          "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Source redirect has no destination.");
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Source returned an empty response.");
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > MAX_FEED_BYTES) {
        await reader.cancel();
        throw new Error("Source exceeds the 3 MB feed response limit.");
      }
      chunks.push(chunk);
    }
    return { url: url.toString(), text: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("Source exceeded the redirect limit.");
}

function isFeed(text) {
  return /<(?:rss|feed)(?:\s|>)/i.test(text.slice(0, 4096));
}

function advertisedFeed(html, baseUrl) {
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attributes = Object.fromEntries(
      [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)]
        .map((match) => [
          match[1].toLowerCase(),
          match[2] ?? match[3] ?? match[4],
        ]),
    );
    if (
      attributes.rel?.toLowerCase().split(/\s+/).includes("alternate") &&
      /^application\/(?:rss|atom)\+xml$/i.test(attributes.type ?? "") &&
      attributes.href
    ) {
      return new URL(attributes.href.replace(/&amp;/gi, "&"), baseUrl).toString();
    }
  }
  return null;
}

export async function readPublishedFeed(source, fetchImpl = fetch) {
  const page = await fetchPublicPage(source.url, fetchImpl);
  if (isFeed(page.text)) return { xml: page.text, url: page.url };
  const feedUrl = advertisedFeed(page.text, page.url);
  if (!feedUrl) {
    return {
      queueReason:
        "No publisher-advertised RSS/Atom feed was found. Add a feed URL or review this source manually.",
    };
  }
  const feed = await fetchPublicPage(feedUrl, fetchImpl);
  if (!isFeed(feed.text)) {
    throw new Error("The advertised feed did not return RSS or Atom.");
  }
  return { xml: feed.text, url: feed.url };
}
