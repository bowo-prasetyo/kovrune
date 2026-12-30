import { useState } from "react";
import { listModels } from "../../models/local-endpoint.ts";
import { explainConnectionFailure } from "../servers.ts";
import type { ServerSettings } from "../settings.ts";

/**
 * Asks for the saved server's API key when it was not remembered (settings.ts, apiKeyMissing), and
 * checks it against the server before research starts.
 */
export function ApiKeyPrompt({
  settings,
  onKey,
  onChangeSetup,
}: {
  settings: ServerSettings;
  onKey: (settings: ServerSettings) => void;
  onChangeSetup: () => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const [rememberKey, setRememberKey] = useState(false);
  const [status, setStatus] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const key = apiKey.trim();
    if (!key) return;
    setStatus({ busy: true });
    try {
      await listModels(settings.baseUrl, { apiKey: key });
      const { apiKeyMissing: _, ...rest } = settings;
      onKey({ ...rest, apiKey: key, rememberKey });
    } catch (error) {
      setStatus({ busy: false, error: await explainConnectionFailure(error, settings.baseUrl) });
    }
  }

  return (
    <section>
      <h2>Enter the server's API key</h2>
      <p>
        Your model server at <code>{settings.baseUrl}</code> needs its API key. Kovrune kept it only until the tab was
        closed, as you chose.
      </p>
      <form onSubmit={submit}>
        <label>
          API key
          <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} autoFocus />
        </label>
        <label className="choice">
          <input type="checkbox" checked={rememberKey} onChange={(e) => setRememberKey(e.target.checked)} />
          Remember the key on this device
        </label>
        <p className="hint">A remembered key is saved in this browser without encryption: anything that runs in Kovrune's page could read it.</p>
        <div className="actions">
          <button type="button" onClick={onChangeSetup}>
            Change setup
          </button>
          <button type="submit" className="primary" disabled={status.busy || !apiKey.trim()}>
            {status.busy ? "Checking…" : "Continue"}
          </button>
        </div>
      </form>
      {status.error && (
        <p className="error" role="alert">
          {status.error}
        </p>
      )}
    </section>
  );
}
