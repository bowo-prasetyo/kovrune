import { useState } from "react";
import { listModels, serverContextLength } from "../../models/local-endpoint.ts";
import {
  contextFromServer,
  explainConnectionFailure,
  MIN_CONTEXT_LENGTH,
  modelLabel,
  RECOMMENDED_GGUF,
  SERVER_PRESETS,
  type ServerKind,
} from "../servers.ts";
import { loopbackAsLocalhost, policySource } from "../csp.ts";
import type { ServerSettings } from "../settings.ts";

/** Why a server address can't be used, for one the page's connection policy can't name (csp.ts). */
export const UNNAMEABLE_ADDRESS =
  "Kovrune can't use an IPv6 address here, except [::1] for this computer: the browser's connection limits, which keep the page from sending your documents anywhere else, have no way to name one. Use the server computer's name (for example http://my-pc.local:8080) or its IPv4 address (for example http://192.168.1.20:8080).";

export function ServerStep({
  initial,
  onBack,
  onContinue,
}: {
  initial?: ServerSettings;
  onBack: () => void;
  onContinue: (settings: ServerSettings) => void;
}) {
  const [kind, setKind] = useState<ServerKind>(initial?.serverKind ?? "llama.cpp");
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? SERVER_PRESETS["llama.cpp"].defaultBaseUrl);
  const [contextLength, setContextLength] = useState(initial?.contextLength ?? 4096);
  const [apiKey, setApiKey] = useState(initial?.apiKey ?? "");
  const [rememberKey, setRememberKey] = useState(initial?.rememberKey ?? false);
  // Set when "[::1]" was rewritten as "localhost".
  const [addressNote, setAddressNote] = useState<string>();
  const [models, setModels] = useState<string[]>();
  const [model, setModel] = useState(initial?.model ?? "");
  const [status, setStatus] = useState<{ busy: boolean; error?: string }>({ busy: false });
  // What the server said about its context (llama.cpp's /props), when it differs from the one typed.
  const [contextNote, setContextNote] = useState<{ text: string; tooSmall?: boolean }>();

  const preset = SERVER_PRESETS[kind];

  function chooseKind(next: ServerKind) {
    setKind(next);
    setBaseUrl(SERVER_PRESETS[next].defaultBaseUrl);
    setModels(undefined);
    setModel("");
  }

  async function connect() {
    setModels(undefined);
    setContextNote(undefined);
    setAddressNote(undefined);
    const address = loopbackAsLocalhost(baseUrl.trim());
    if (!policySource(address)) {
      setStatus({ busy: false, error: /\[[0-9a-f:.]+\]/i.test(address) ? UNNAMEABLE_ADDRESS : "Enter an address that starts with http:// or https://, such as http://127.0.0.1:8080/v1." });
      return;
    }
    if (address !== baseUrl.trim()) {
      setBaseUrl(address);
      setAddressNote("Kovrune writes [::1] as localhost, which reaches the same server, so that it can limit the page's connections to it.");
    }
    setStatus({ busy: true });
    try {
      const key = apiKey.trim() || undefined;
      const found = await listModels(address, { apiKey: key });
      if (!found.length) throw new Error("The server is running but reports no models. Load a model and try again.");
      // Ollama has no /props; llama.cpp and other servers may.
      const reported = kind === "ollama" ? undefined : await serverContextLength(address, { apiKey: key });
      const server = contextFromServer(reported, contextLength);
      setContextLength(server.contextLength);
      if (server.note) setContextNote({ text: server.note, tooSmall: server.tooSmall });
      setModels(found);
      setModel((current) => (found.includes(current) ? current : found[0]!));
      setStatus({ busy: false });
    } catch (error) {
      setStatus({ busy: false, error: await explainConnectionFailure(error, address) });
    }
  }

  return (
    <section>
      <h2>Connect to your model server</h2>

      <fieldset>
        <legend>Server</legend>
        {(Object.keys(SERVER_PRESETS) as ServerKind[]).map((id) => (
          <label key={id} className="choice">
            <input type="radio" name="server" checked={kind === id} onChange={() => chooseKind(id)} />
            {SERVER_PRESETS[id].label}{" "}
            <span className={`badge ${SERVER_PRESETS[id].support}`}>{SERVER_PRESETS[id].support}</span>
          </label>
        ))}
      </fieldset>

      {preset.support === "experimental" && (
        <p className="warning">
          {preset.label} is experimental. In testing, Ollama 0.40.10 with Qwen3.5 repeated the same search on every step;
          the model test will tell you whether your setup works.
        </p>
      )}

      {kind === "llama.cpp" && (
        <details>
          <summary>How to start llama.cpp server</summary>
          <ol>
            <li>
              Install llama.cpp from{" "}
              <a href="https://github.com/ggml-org/llama.cpp/releases" target="_blank" rel="noreferrer">
                its releases page
              </a>{" "}
              or build it from source.
            </li>
            <li>
              Download the recommended model:{" "}
              <a href={RECOMMENDED_GGUF.url} target="_blank" rel="noreferrer">
                {RECOMMENDED_GGUF.name}
              </a>
              .
            </li>
            <li>
              Start the server:
              <pre>{`llama-server -m ${RECOMMENDED_GGUF.file} -c 4096 -np 1 --jinja --port 8080`}</pre>
            </li>
          </ol>
          <p>
            On an 8 GB laptop, the smaller Qwen3.5-2B also works but answers fewer questions correctly. If the browser
            and the server run on different systems (for example Windows and WSL), add <code>--host 0.0.0.0</code>.
          </p>
        </details>
      )}

      <label>
        Server address
        <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} spellCheck={false} />
      </label>
      {addressNote && (
        <p className="hint" role="status">
          {addressNote}
        </p>
      )}
      <label>
        API key (optional)
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label className="choice">
        <input type="checkbox" checked={rememberKey} onChange={(e) => setRememberKey(e.target.checked)} />
        Remember the key on this device
      </label>
      <p className="hint">
        Only if the server was started with one, such as llama.cpp's <code>--api-key</code>: recommended for a server on
        another computer, so that others on the network can't use it. Unless you tick Remember, the key is kept only
        until you close this tab, and Kovrune asks for it again next time. A remembered key is saved in this browser
        without encryption: anything that runs in Kovrune's page could read it.
      </p>
      <label>
        Context length (tokens)
        <input
          type="number"
          min={MIN_CONTEXT_LENGTH}
          step={1024}
          value={contextLength}
          onChange={(e) => setContextLength(Number(e.target.value))}
        />
      </label>
      {kind === "ollama" && (
        <p className="hint">
          Ollama says how much context it gives a model once the model is loaded, so Kovrune checks it after the model
          test. It cuts longer prompts without saying so.
        </p>
      )}
      {contextNote && (
        <p className={contextNote.tooSmall ? "warning" : "hint"} role="status">
          {contextNote.text}
        </p>
      )}

      <div className="actions">
        <button onClick={onBack}>Back</button>
        <button onClick={connect} disabled={status.busy}>
          {status.busy ? "Connecting…" : models ? "Reconnect" : "Connect"}
        </button>
      </div>

      {status.error && (
        <p className="error" role="alert">
          {status.error}
        </p>
      )}

      {models && (
        <>
          <label>
            Model
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((id) => (
                <option key={id} value={id}>
                  {modelLabel(id)}
                </option>
              ))}
            </select>
          </label>
          <div className="actions">
            <button
              className="primary"
              disabled={!model || contextLength < MIN_CONTEXT_LENGTH}
              onClick={() =>
                onContinue({
                  path: "local-server",
                  serverKind: kind,
                  baseUrl: loopbackAsLocalhost(baseUrl.trim()),
                  model,
                  contextLength,
                  ...(apiKey.trim() ? { apiKey: apiKey.trim(), rememberKey } : {}),
                })
              }
            >
              Test this model
            </button>
          </div>
        </>
      )}
    </section>
  );
}
