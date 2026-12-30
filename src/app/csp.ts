// The app's Content Security Policy (docs/design.md §7.3).
//
// The base policy is a <meta> tag added to index.html at build time, because GitHub
// Pages cannot send headers (§7.4). It allows only the app's own scripts. It can't
// limit connections much: setup must reach whatever model server address the user
// types, including another computer by IP address, which a policy can't list in
// advance, and in CSP a source of `http:` also allows `https:`.
//
// Once a setup is saved, the app adds a second policy that allows connections only to
// the known hosts and that setup's model server. Policies add up, so this can only
// narrow the first; changing the setup reloads the page to start from the base policy.
//
// A meta policy can't set frame-ancestors and doesn't apply inside workers. Hosts that
// read a _headers file (Cloudflare Pages, M2 slice 5) also send it as a header, which
// covers both (headersFile below).

/** Hosts the app fetches over HTTPS: model downloads, and the open sources the user can tick. */
export const CONNECT_HOSTS = [
  // Model weights; large files redirect to Hugging Face's CDN hosts.
  "https://huggingface.co",
  "https://*.huggingface.co",
  "https://*.hf.co",
  // WebLLM's compiled model libraries.
  "https://raw.githubusercontent.com",
  "https://*.wikipedia.org",
  "https://api.openalex.org",
  // arXiv: searched through DataCite, and papers' PDFs read whole from arXiv (sources/arxiv.ts).
  "https://api.datacite.org",
  "https://arxiv.org",
  // DataCite works on Zenodo: their records and PDFs (sources/datacite.ts).
  "https://zenodo.org",
  // Europe PMC: its search, records and open-access full texts (sources/europepmc.ts).
  "https://www.ebi.ac.uk",
  // INSPIRE-HEP: its search and records (sources/inspire.ts).
  "https://inspirehep.net",
  // PubChem: compounds' properties, synonyms, descriptions and experimental properties (sources/pubchem.ts).
  "https://pubchem.ncbi.nlm.nih.gov",
  // Alexandria: computed crystal structures through its OPTIMADE API (sources/alexandria.ts).
  "https://alexandria.icams.rub.de",
  // Crossref: ChemRxiv's preprint records and abstracts (sources/chemrxiv.ts).
  "https://api.crossref.org",
  // EPO Open Patent Services: its token, searches and patents, with the user's own key (sources/patents.ts).
  "https://ops.epo.org",
];

export const CSP_DIRECTIVES: Record<string, string[]> = {
  "default-src": ["'self'"],
  // No inline or third-party scripts. WebLLM and pdf.js compile WebAssembly, which needs 'wasm-unsafe-eval'.
  "script-src": ["'self'", "'wasm-unsafe-eval'"],
  "worker-src": ["'self'"],
  // Narrowed once a setup is saved (connectionPolicy).
  "connect-src": ["'self'", "https:", "http:"],
  "img-src": ["'self'", "data:", "blob:"],
  "style-src": ["'self'"],
  "font-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'none'"],
};

export function contentSecurityPolicy(): string {
  return Object.entries(CSP_DIRECTIVES)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/**
 * The server's origin as a policy can name it, or undefined when it can't: a policy has no way to
 * write an IPv6 address such as http://[::1]:8080, nor an address that is not http or https.
 */
export function policySource(serverUrl: string): string | undefined {
  let origin: string;
  try {
    origin = new URL(serverUrl).origin;
  } catch {
    return undefined;
  }
  return /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(origin) ? origin : undefined;
}

/**
 * The address with an IPv6 loopback host ("[::1]") written as "localhost", which a policy can name
 * and which browsers resolve to both ::1 and 127.0.0.1, so a server listening on ::1 is still reached.
 * Any other address is returned as it is.
 */
export function loopbackAsLocalhost(serverUrl: string): string {
  try {
    const url = new URL(serverUrl);
    if (url.hostname !== "[::1]") return serverUrl;
    url.hostname = "localhost";
    // URL adds a "/" to a bare origin; keep the address as it was typed.
    return /^[a-z]+:\/\/[^/]+$/i.test(serverUrl.trim()) ? url.origin : url.href;
  } catch {
    return serverUrl;
  }
}

/**
 * The policy that limits connections to the known hosts and the saved setup's model server, if any.
 * A server whose address a policy can't name is left out, so the page can't reach it: the limit holds
 * rather than falling back to the base policy, which allows any http and https address. Setup refuses
 * such addresses, and settings saved with one are dropped (settings.ts), so this is a last line.
 */
export function connectionPolicy(serverUrl?: string): string {
  const sources = ["'self'", ...CONNECT_HOSTS];
  const server = serverUrl ? policySource(serverUrl) : undefined;
  if (server) sources.push(server);
  return `connect-src ${sources.join(" ")}`;
}

let restricted = false;

/** Adds the connection policy to the page, once. */
export function restrictConnections(serverUrl: string | undefined, doc: Document = document): void {
  if (restricted) return;
  const policy = connectionPolicy(serverUrl);
  const meta = doc.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = policy;
  doc.head.append(meta);
  restricted = true;
}

/**
 * The _headers file for hosts that read one, such as Cloudflare Pages: the same policy as
 * a header, which also stops other sites from framing the app and covers workers, plus
 * the usual hardening headers.
 */
export function headersFile(): string {
  const headers: Array<[string, string]> = [
    ["Content-Security-Policy", `${contentSecurityPolicy()}; frame-ancestors 'none'`],
    ["X-Frame-Options", "DENY"],
    ["X-Content-Type-Options", "nosniff"],
    // Requests to Hugging Face, Wikipedia and OpenAlex don't say which page they came from.
    ["Referrer-Policy", "no-referrer"],
    ["Cross-Origin-Opener-Policy", "same-origin"],
    ["Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()"],
  ];
  return `/*\n${headers.map(([name, value]) => `  ${name}: ${value}`).join("\n")}\n`;
}
