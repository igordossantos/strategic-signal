import { useState, type FormEvent } from "react";
import { KeyRound, RefreshCw } from "lucide-react";
import {
  disconnectModel,
  discoverLocalService,
  saveModelConnection,
  testModelConnection,
  type LocalServiceState,
  type LocalSession,
  type ModelAuthType,
} from "../lib/localApi";
import { Badge, Button, Modal } from "./ui";

interface ModelConnectionModalProps {
  service: LocalServiceState;
  onChange: (service: LocalServiceState) => void;
  onClose: () => void;
}

export function ModelConnectionModal({ service, onChange, onClose }: ModelConnectionModalProps) {
  const connection = service.status === "ready" ? service.modelConnection : null;
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? "");
  const [model, setModel] = useState(connection?.model ?? "");
  const [authType, setAuthType] = useState<ModelAuthType>(connection?.authType ?? "bearer");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const changed = !connection ||
    endpoint.trim() !== connection.endpoint ||
    model.trim() !== connection.model ||
    authType !== connection.authType ||
    Boolean(apiKey);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (service.status !== "ready") return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = await saveModelConnection(service, { endpoint, model, authType, apiKey });
      onChange(next);
      setEndpoint(next.modelConnection?.endpoint ?? endpoint);
      setApiKey("");
      setMessage("Connection saved in local server memory. Test it before generating a summary.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The connection could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function operate(action: (session: LocalSession) => Promise<void>): Promise<void> {
    if (service.status !== "ready") return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action(service);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The model operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function refresh(): Promise<void> {
    setBusy(true);
    setError("");
    try {
      const next = await discoverLocalService();
      onChange(next);
      if (next.status !== "ready") setError(next.status === "unavailable" ? next.reason : "Local runtime is still connecting.");
      else setMessage("Local runtime connection refreshed.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The local runtime could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      title="Model connection"
      description="Use an OpenAI-compatible Chat Completions endpoint. Credentials stay in the local server's memory."
    >
      <div className="connection-privacy-note">
        <KeyRound size={19} aria-hidden="true" />
        <p>
          Your key is never written to disk, browser storage, workspace exports,
          or GitHub. Re-enter it after restarting the local server. Only the stories
          you select, their relevance context, and your summary instructions are sent
          to your configured endpoint when you generate a summary.
        </p>
      </div>
      {service.status !== "ready" ? (
        <div className="form-error" role="alert">
          {service.status === "checking" ? "Checking the local runtime..." : service.reason}
          <p>Start the app with <code>npm run dev</code>, then open its local URL.</p>
        </div>
      ) : null}
      <form className="editor-form" onSubmit={(event) => void save(event)}>
        <fieldset className="connection-fields" disabled={busy || service.status !== "ready"}>
          <div className="form-grid">
            <label className="form-field form-field-wide">
              <span>Chat completions URL</span>
              <input
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                placeholder="https://your-model-endpoint/v1/chat/completions"
                autoComplete="off"
                required
              />
              <small>
                A /v1 URL is expanded automatically. For deployment-based endpoints,
                include the deployment path and required api-version query parameter.
              </small>
            </label>
            <label className="form-field">
              <span>Model or deployment name</span>
              <input value={model} onChange={(event) => setModel(event.target.value)} required maxLength={200} autoComplete="off" />
            </label>
            <label className="form-field">
              <span>Authentication</span>
              <select value={authType} onChange={(event) => {
                const value = event.target.value;
                if (value === "bearer" || value === "api-key" || value === "none") setAuthType(value);
              }}>
                <option value="bearer">Bearer token (OpenAI-compatible)</option>
                <option value="api-key">api-key header (deployment endpoints)</option>
                <option value="none">No key (local loopback model only)</option>
              </select>
            </label>
            {authType !== "none" ? (
              <label className="form-field form-field-wide">
                <span>API key</span>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  placeholder={connection?.hasKey ? "Key held in memory; leave blank to keep this connection's key" : "Enter your API key"}
                  autoComplete="new-password"
                  spellCheck={false}
                />
              </label>
            ) : null}
          </div>
          <div className="connection-actions">
            <Button type="submit" variant="primary" disabled={!changed}>Save connection</Button>
            <Button
              type="button"
              disabled={!connection || changed}
              onClick={() => void operate(async (session) => setMessage(await testModelConnection(session)))}
            >
              Test connection
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={!connection}
              onClick={() => void operate(async (session) => {
                onChange(await disconnectModel(session));
                setApiKey("");
                setMessage("Disconnected. The local server has discarded the key.");
              })}
            >
              Disconnect
            </Button>
          </div>
        </fieldset>
      </form>
      <p className="connection-hint">Testing sends a small request to your model and may incur usage charges. Summary generation requires JSON-mode support.</p>
      <div className="connection-actions">
        <Badge tone={connection ? "success" : "neutral"}>{connection ? `Configured: ${connection.model}` : "No model configured"}</Badge>
        <Button type="button" variant="quiet" size="small" disabled={busy} onClick={() => void refresh()}>
          <RefreshCw size={14} className={busy ? "status-refreshing" : ""} aria-hidden="true" />
          Reconnect local runtime
        </Button>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {message ? <p className="connection-message" role="status">{message}</p> : null}
    </Modal>
  );
}
