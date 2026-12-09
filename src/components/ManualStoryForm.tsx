import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { importCollectionResult } from "../lib/collectionImport";
import type { Signal, Source } from "../types";
import { Button } from "./ui";

interface ManualStoryFormProps {
  sources: Source[];
  signals: Signal[];
  onAdd: (signals: Signal[], reviewIds: string[]) => void;
  onNotify: (message: string, tone?: "success" | "error") => void;
}

export function ManualStoryForm({ sources, signals, onAdd, onNotify }: ManualStoryFormProps) {
  const [sourceId, setSourceId] = useState("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [publishedAt, setPublishedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [permission, setPermission] = useState(false);
  const [error, setError] = useState("");

  function addStory(event: FormEvent): void {
    event.preventDefault();
    setError("");
    try {
      const source = sources.find((item) => item.id === sourceId);
      if (!source) throw new Error("Choose the source to attribute this story to.");
      const link = new URL(url.trim());
      if (!["http:", "https:"].includes(link.protocol) || link.username || link.password) {
        throw new Error("Use an HTTP(S) source link without credentials.");
      }
      if (!permission || !title.trim() || !notes.trim()) {
        throw new Error("Add a title, notes, and confirmation that you may use this content.");
      }
      const result = importCollectionResult(JSON.stringify({
        schemaVersion: 1,
        runId: `notes-${crypto.randomUUID()}`,
        createdAt: new Date().toISOString(),
        items: [{
          id: `${source.id}:${link.toString()}`,
          sourceId: source.id,
          title: title.trim(),
          url: link.toString(),
          summary: notes.trim(),
          publishedAt,
          topics: ["permissioned-notes"],
        }],
      }), sources, signals);
      const attributed = result.signals.map((signal): Signal => ({
        ...signal,
        evidence: "commentary",
        customerSafe: false,
        details: ["User-supplied notes or permitted content. Not automatically retrieved or independently verified."],
        tags: [...signal.tags, "manual-note"],
      }));
      if (!result.reviewIds.length) throw new Error("The story could not be added. Check its title, source, and link.");
      onAdd(attributed, result.reviewIds);
      onNotify(attributed.length ? "Attributed notes added. Select this story in the digest builder." : "This story already exists and is available in your review list.");
      setTitle("");
      setUrl("");
      setNotes("");
      setPermission(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The story could not be added.");
    }
  }

  return (
    <section className="manual-story-panel" aria-labelledby="manual-story-title">
      <p className="eyebrow">LinkedIn and other manual sources</p>
      <h2 id="manual-story-title">Add your own attributed notes</h2>
      <p>
        This app does not scrape LinkedIn, automate a signed-in browser, or use login
        cookies. Add your own notes about a post, or content you have permission to
        reuse and send to your model. A link alone is not treated as collected content.
        Automated LinkedIn integration would require suitable approved API access.
      </p>
      <form onSubmit={addStory}>
        <div className="form-grid">
          <label className="form-field">
            <span>Attribution source</span>
            <select value={sourceId} onChange={(event) => setSourceId(event.target.value)} required>
              <option value="">Choose a source</option>
              {sources.map((source) => <option value={source.id} key={source.id}>{source.name}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span>Publication date</span>
            <input type="date" value={publishedAt} onChange={(event) => setPublishedAt(event.target.value)} required />
          </label>
          <label className="form-field form-field-wide">
            <span>Story title</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={300} />
          </label>
          <label className="form-field form-field-wide">
            <span>Original post or article URL</span>
            <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} required />
          </label>
          <label className="form-field form-field-wide">
            <span>Your own notes or permitted content</span>
            <textarea rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} required maxLength={2000} />
          </label>
        </div>
        <label className="permission-confirmation">
          <input type="checkbox" checked={permission} onChange={(event) => setPermission(event.target.checked)} required />
          <span>These are my own notes, or I have permission to reuse this content and send it to my configured model.</span>
        </label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <Button type="submit" variant="secondary"><Plus size={16} aria-hidden="true" />Add story to review</Button>
      </form>
    </section>
  );
}
