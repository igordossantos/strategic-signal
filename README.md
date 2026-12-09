# Strategic Signal

Strategic Signal by Igor turns trusted technology sources into fast, customer-ready intelligence personally curated for the conversation in front of him.

It is designed for Igor Dos Santos, Cloud and AI Solutions Engineer at Microsoft. The taxonomy is deliberately open: the briefing can span any platform, product, architecture, or emerging idea relevant to a customer's priorities.

Public URL: <https://igordossantos.github.io/strategic-signal/>

## One-click local workflow

The local app now supports **Gather news -> Select stories -> Generate AI summary**
without copying commands, downloading workflow artifacts, or manually importing
results. The GitHub repository remains the code and deployment home; GitHub Pages
remains a static reading experience, not a private collection/model backend.

1. Start the app with `npm run dev` and open the printed loopback URL.
2. Open **Collect**. Enabled sources and **Everything** are selected by default.
   Adjust the inclusive date window if needed, then click **Gather news**.
3. Read the per-source coverage report. RSS/Atom feeds are fetched automatically;
   blog pages are checked for publisher-advertised feeds. Failed sources and
   unsupported/manual sources are never labelled complete.
4. Click **Select stories**. The latest collection includes both new and
   previously seen stories, with duplicate observations merged rather than
   hidden. Select up to 15 stories for an AI summary.
5. Open **Model connection** in Digest or the key button in the header. Enter your
   full OpenAI-compatible Chat Completions URL, model/deployment name, authentication
   method, and API key. A URL ending in `/v1` is expanded to `/v1/chat/completions`.
   Include any required deployment path and API-version query parameter.
6. Click **Save connection**, optionally **Test connection**, then **Generate AI
   summary**. The endpoint must support JSON-object response mode. Test calls and
   generation may incur model-provider usage charges.
7. Read the saved summary, including source citations, themes, caveats, and reading
   order. Use **Download summary** for a Markdown copy.

Keys are held only in the local server and short-lived model process memory. They
are not written to disk, browser storage, workspace exports, or GitHub. Re-enter
the key after restarting the server; **Disconnect** discards the configured key.
Remote model endpoints require HTTPS, redirects are not followed, and keyless
HTTP model connections are limited to loopback. The local API binds to
`127.0.0.1` and requires same-origin requests and a per-process session token.

Only the selected stories, their relevance context, the audience, and your
instructions are sent to the configured model. Sources, collected stories,
the latest review list, selections, and generated digests persist in the
browser workspace. Those contents may be private: use a trusted model endpoint.

**Moving from the published site:** browser storage is origin-specific. Export
your workspace from the existing site and import it into the local app once to
carry over custom sources, tags, and priority signals.

### LinkedIn and coverage limits

There is no LinkedIn scraping, browser extension, signed-in browser automation,
or cookie collection. Under **Collect -> Add your own attributed notes**, add
your own notes about a post or content you have permission to reuse and send to
your model. Keep the original link and attribution. These entries are labelled
commentary, not independently verified facts, and do not imply complete profile
coverage.

Automatic LinkedIn post access would require appropriate approved API permissions
or a separately authorized arrangement; the current app does not have that
access. This is a conservative product boundary, not a legal guarantee. See
[LinkedIn User Agreement, section 8.2](https://www.linkedin.com/legal/user-agreement)
and the [Posts API permissions](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api).

Public feeds can also expire older entries. The app reports the available feed
range and warns when the requested start predates it. It does not claim to
retrieve complete website histories or read the full text behind every headline.
Collection windows use inclusive UTC calendar dates.

## Current release

Milestone 1 delivers:

- A polished, responsive briefing experience.
- Search across content, products, tags, audiences, and relevance explanations.
- Audience, platform, section, status, evidence, and protected-signal filters.
- Two-level collapsible sections such as `Microsoft Fabric > Admin & Governance`.
- Evidence status, source links, source discrepancies, protected-signal flags, and suggested next steps.
- Priority-signal-backed explanations for Farmers Insurance, Zurich Insurance Group, and Zurich Brazil.
- A discussion list with Markdown and CSV export.
- Automatic topic hashtags plus personal per-item hashtags.
- Clickable hashtag filtering and a personal hashtag editor on every signal card.
- Hashtags included in Markdown, CSV, and workspace exports.
- Priority-lens hashtags offered directly inside the item hashtag editor.
- Source and priority-signal management screens.
- Dynamic customer, subsidiary, and priority filters generated from active priority signals.
- Hashtag-powered Priority Lenses: one primary direct-assignment hashtag, supporting topic hashtags, and optional phrase fallbacks.
- A reusable archive imported from both predecessor projects.
- A dedicated Collection screen for selecting people, sources, topics, and exact inclusive date windows.
- Select all, add, edit, and delete controls directly inside Who & Where.
- Explicit Everything versus Specific topics collection modes.
- Per-source technology and coverage tags that explain what "everything" from that person represents.
- Browser-local custom sources embedded into generated GitHub Actions commands as validated source overrides.
- Live GitHub Actions execution status with queued, running, succeeded, failed, and cancelled states.
- Correlation between browser-prepared requests and remote runs through a stable request id.
- Persistent SHA-256 duplicate detection across the archive, the current run, and prior workflow runs.
- Validated collection-result import into the private browser workspace.
- A Digest Builder for selecting centralized items and reading an immediate structured digest.
- Optional Azure OpenAI synthesis with intent, depth, audience, and additional instructions.
- Private AI digest import and browser-local digest library.
- Archive-only reuse without a new network collection.
- Date-window RSS/Atom collection through GitHub Actions.
- Explicit browser-assisted queues for LinkedIn and manual queues for reference sources.
- Versioned browser-local persistence plus workspace import and export.
- Light and dark themes, keyboard search, reduced-motion support, print styling, and responsive layouts.
- Automated test, build, audit, and GitHub Pages deployment.

The briefing opens with a focused current set for speed and exposes imported research through its catalog-scope filter. The local runtime provides direct public-feed collection and UI-configured model synthesis. Scheduled collection and approved LinkedIn API integration are not implemented.

The imported archive currently contains:

- 208 FabCon briefing announcements with rich summaries and citations.
- 51 indexed Fabric Digest signals.
- 259 normalized reusable signals after migration.
- 41 normalized source definitions.
- 20 curated LinkedIn people.
- Five prior run records and the existing deduplication fingerprints.

## Project documents

- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Current checkpoint](docs/CHECKPOINT.md)

## Design principles

1. **Official sources establish facts.** Expert and social sources provide framing.
2. **Priority signals shape relevance, not truth.** A relevance explanation is a suggested discussion point, never a claim about a customer's environment.
3. **Protected signals always surface.** Breaking changes, hard dates, security, licensing, pricing, and source conflicts cannot be optimized away.
4. **Private inputs remain private by default.** Source edits and priority signals stay in the current browser until explicitly exported.
5. **Personal organization stays portable.** Personal hashtags are saved in the versioned workspace and travel with workspace exports.
6. **LinkedIn access is permission-aware.** The product does not scrape profiles, store LinkedIn credentials, or pretend a full profile history can be enumerated.

## Local development

Requirements:

- Node.js 24
- npm 11 or later

```powershell
npm install
npm run dev
```

Open the local URL printed by the application.

For a built local app without the development server:

```powershell
npm run build
npm start
```

Open `http://127.0.0.1:4173/strategic-signal/`. Use `npm run dev -- --port 5180`
or `npm start -- --port 4180` if the default port is already in use. `npm run
preview` remains static-only and does not provide the local collection/model API.

## Validation

```powershell
npm run lint
npm test
npm run build
npm audit --omit=dev

# Or run the complete gate:
npm run check
```

The production site is generated in `dist/`.

## Collection runs

The local **Gather news** button runs the collector and centralizes the result
automatically. The optional GitHub Actions section retains the existing manual
workflow for remote runs. To use that alternative:

1. Choose an inclusive start and end date.
2. Choose **Everything** or **Specific topics**.
3. If needed, enter topics or technologies.
4. Select all sources or choose automatic feeds, LinkedIn people, and reference sources individually.
5. Add, edit, or delete sources directly in Who & Where.
6. Reuse matching archive candidates without collecting again.
7. Prepare a collection request and copy the exact GitHub CLI command.
8. Open the GitHub Actions workflow and download the resulting JSON artifact.

The optional GitHub Execution status panel:

- Reads the public GitHub Actions API without storing a token.
- Refreshes every 90 seconds while its section is open.
- Shows run ids, attempts, timestamps, durations, conclusions, and active step progress.
- Links directly to each GitHub run and its result artifact.
- Clearly distinguishes a locally prepared request from a workflow that actually started.

## Duplicate detection

Every collected item receives SHA-256 fingerprints for:

- Canonical URL
- Normalized title
- Normalized title plus content
- External source id or feed guid

Each observation is classified as:

- `new`
- `archive`
- `prior-run`
- `same-run`

Only new items are written to the artifact's `items` collection. Duplicates are
retained separately with their reason and original item reference for auditing.
GitHub Actions restores and saves the duplicate index between workflow runs.
The local latest-collection picker also reuses duplicate observations: an item
seen by a prior run but not yet in this workspace can still be saved and selected.

## Digest Builder

The preferred local flow is documented above. The optional GitHub-based flow is:

1. Run collection and download its artifact.
2. Use **Import result** in Collect to centralize the new items in the browser workspace.
3. Open **Digest**.
4. Search and select current, collected, or archived items.
5. Read the immediate structured digest without an external model.
6. Optionally prepare an Azure OpenAI digest for a deeper synthesis.
7. Download `digest.json` from the workflow artifact and import it into the private digest library.

AI digests support:

- Internal briefing
- Customer-ready briefing
- Learning digest
- Executive summary
- Concise, standard, and deep output
- Named customer or subsidiary audience
- Additional instructions

GitHub Models inference was retired in July 2026, so the strong-model workflow uses Azure OpenAI / Microsoft Foundry rather than the retired GitHub Models endpoint.

Configure these GitHub repository secrets:

- `AZURE_OPENAI_ENDPOINT`
- `AZURE_OPENAI_API_KEY`
- `AZURE_OPENAI_DEPLOYMENT`

Optional repository variable:

- `AZURE_OPENAI_API_VERSION` — defaults to `2024-10-21`

The GitHub workflow never sends an Azure credential to the browser. Its results
remain workflow artifacts until deliberately imported. The local flow instead
uses a memory-only connection configured in the UI and saves validated results
directly to the browser library. No model credentials are included in workspace
exports.

Run the collector locally:

```powershell
npm run collect -- `
  --from 2026-10-01 `
  --to 2026-10-15 `
  --sources fabric-updates-rss,pbi-updates-rss `
  --topics "agents,governance,sql"
```

Regenerate the reusable archive from the two sibling projects:

```powershell
npm run import:legacy
```

Collection modes:

- **Automatic** — RSS and Atom feeds collected in the exact date window.
- **LinkedIn / permitted notes** — manual attributed notes or content the user has permission to reuse; no automated LinkedIn access. The legacy stored mode identifier remains `browser-assisted` for workspace compatibility.
- **Reference** — blog pages are checked for advertised feeds; unsupported sources remain an explicit manual queue.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/components/BriefingView.tsx` | Search, filters, hierarchy, cards, and discussion list |
| `src/components/SourcesView.tsx` | Source-management experience |
| `src/components/GuidanceView.tsx` | Customer priority-signal experience |
| `src/components/CollectionView.tsx` | Date-window, source, person, topic, archive-reuse, and run-preparation experience |
| `src/components/DigestView.tsx` | Selection, immediate reading digest, Azure OpenAI request, run status, and private digest library |
| `src/components/AboutView.tsx` | Method, architecture, and delivery roadmap |
| `src/data/seed.ts` | Starter sources, priority signals, and normalized news |
| `src/lib/signals.ts` | Pure filtering, sorting, grouping, and export logic |
| `src/lib/workspace.ts` | Versioned local persistence and validated import |
| `src/lib/archive.ts` | Runtime archive loading and schema validation |
| `src/lib/collectionImport.ts` | Validated run-result centralization and local duplicate protection |
| `src/lib/digestImport.ts` | Structured AI digest validation |
| `scripts/import-legacy.mjs` | Repeatable migration from both predecessor projects |
| `scripts/collect.mjs` | Date-window RSS/Atom collector and assisted-source queue |
| `scripts/build-digest.mjs` | Grounded Azure OpenAI digest request and response validation |
| `scripts/serve.mjs` | Loopback-only local application server, with Vite in development |
| `scripts/local-api.mjs` | Private collection/model API and memory-only model configuration |
| `scripts/public-feeds.mjs` | Bounded public-feed fetching, advertised-feed discovery, and LinkedIn exclusion |
| `src/lib/localApi.ts` | Typed local API client and direct collection/summary requests |
| `src/components/ModelConnectionModal.tsx` | Model endpoint, authentication, key, and connection-test UI |
| `src/components/ManualStoryForm.tsx` | Attributed notes and permission confirmation |
| `src/lib/githubRuns.ts` | Public GitHub Actions run and job status client |
| `public/data/archive.json` | Normalized reusable intelligence archive |
| `config/collection-sources.json` | Source capabilities used by collection runs |
| `.github/workflows/collect.yml` | Manual date-window collection workflow |
| `.github/workflows/digest.yml` | Private Azure OpenAI digest workflow |
| `docs/IMPLEMENTATION_PLAN.md` | Product, architecture, safety, and delivery plan |
| `docs/CHECKPOINT.md` | Current execution checkpoint |
| `.github/workflows/pages.yml` | Validation and GitHub Pages deployment |

## Privacy and safety

- Do not commit confidential customer priority signals to this public repository.
- Do not place API keys, GitHub tokens, LinkedIn cookies, or credentials in source code, saved workspaces, or public configuration. Enter model keys only through the local connection UI.
- Workspace exports may contain private priority signals. Treat exported JSON as customer-sensitive.
- Verify current availability, licensing, pricing, and regional support before making decisions.
- Strategic Signal is not a contractual roadmap or an official publication of Microsoft or any customer.
