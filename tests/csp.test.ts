import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prebuiltAppConfig } from "@mlc-ai/web-llm";
import { connectionPolicy, contentSecurityPolicy, CSP_DIRECTIVES, headersFile, loopbackAsLocalhost } from "../src/app/csp.ts";
import { pinnedAppConfig } from "../src/models/pinned.ts";

/**
 * Whether a connect-src source list allows a URL, for the kinds of source used here.
 * As in CSP, a source with scheme http: also allows https:.
 */
function allows(policy: string, url: string): boolean {
  const target = new URL(url);
  const sources = policy.replace(/^connect-src /, "").split(" ");
  return sources.some((source) => {
    if (source === "'self'") return false;
    const schemeOk = (scheme: string) => scheme === target.protocol || (scheme === "http:" && target.protocol === "https:");
    if (/^[a-z]+:$/.test(source)) return schemeOk(source);
    const match = /^([a-z]+:)\/\/(\*\.)?([^:/]+)(?::(\d+|\*))?$/.exec(source)!;
    if (!schemeOk(match[1]!)) return false;
    const hostOk = match[2] ? target.hostname.endsWith(`.${match[3]}`) : target.hostname === match[3];
    const defaultPort = target.protocol === "https:" ? "443" : "80";
    const portOk = match[4] === "*" || (match[4] ?? defaultPort) === (target.port || defaultPort) || (!match[4] && target.protocol === "https:" && match[1] === "http:");
    return hostOk && portOk;
  });
}

const pinned = pinnedAppConfig(prebuiltAppConfig).model_list.find((r) => r.model_id === "Qwen3.5-4B-q4f16_1-MLC")!;
const KNOWN = [
  `${pinned.model}params_shard_0.bin`,
  "https://cas-bridge.xethub.hf.co/xet-bridge-us/abc",
  "https://us.gcp.cdn.hf.co/xet-bridge-us/abc",
  "https://cdn-lfs.huggingface.co/repos/abc",
  pinned.model_lib,
  "https://ja.wikipedia.org/w/api.php",
  "https://api.openalex.org/works",
  "https://arxiv.org/pdf/2005.11401",
  "https://api.datacite.org/dois",
  "https://zenodo.org/api/records/15310522/files/paper.pdf/content",
  "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
  "https://www.ebi.ac.uk/europepmc/webservices/rest/PMC10865779/fullTextXML",
  "https://inspirehep.net/api/literature?q=recid%3A1124337",
];

describe("content security policy", () => {
  it("allows only the app's own scripts, and no inline code", () => {
    assert.deepEqual(CSP_DIRECTIVES["script-src"], ["'self'", "'wasm-unsafe-eval'"]);
    assert.doesNotMatch(contentSecurityPolicy(), /unsafe-inline|'unsafe-eval'/);
    assert.deepEqual(CSP_DIRECTIVES["object-src"], ["'none'"]);
    assert.deepEqual(CSP_DIRECTIVES["base-uri"], ["'none'"]);
  });

  it("lets setup reach any model server address", () => {
    const base = `connect-src ${CSP_DIRECTIVES["connect-src"]!.join(" ")}`;
    for (const url of ["http://127.0.0.1:8080/v1", "http://192.168.1.20:8080/v1", "http://my-desktop.local:8080/v1", ...KNOWN]) {
      assert.ok(allows(base, url), url);
    }
  });

  it("after setup, allows the known hosts and the saved model server only", () => {
    const policy = connectionPolicy("http://192.168.1.20:8080/v1")!;
    for (const url of [...KNOWN, "http://192.168.1.20:8080/v1/chat/completions"]) assert.ok(allows(policy, url), url);
    for (const url of [
      "https://example.com/collect",
      "http://example.com/collect",
      "http://192.168.1.21:8080/v1",
      "http://192.168.1.20:9090/v1",
      "https://huggingface.co.example.com/x",
      "https://evil-wikipedia.org/x",
    ]) {
      assert.equal(allows(policy, url), false, url);
    }
    assert.equal(allows(connectionPolicy(undefined)!, "http://127.0.0.1:8080/v1"), false, "browser path: no model server");
  });

  it("keeps the limit, without the server, when the server address can't be written in a policy", () => {
    // The base policy allows any http and https address; falling back to it would lift the limit.
    for (const url of ["http://[::1]:8080/v1", "http://[fd00::5]:8080/v1", "not a url"]) {
      assert.equal(connectionPolicy(url), connectionPolicy(), url);
      assert.equal(allows(connectionPolicy(url), "http://evil.example.com/x"), false, url);
    }
    assert.equal(connectionPolicy("http://localhost:11434/v1"), `${connectionPolicy()} http://localhost:11434`);
  });

  it("writes an IPv6 loopback address as localhost, and leaves other addresses as typed", () => {
    assert.equal(loopbackAsLocalhost("http://[::1]:8080/v1"), "http://localhost:8080/v1");
    assert.equal(loopbackAsLocalhost("http://[::1]:8080"), "http://localhost:8080");
    assert.equal(loopbackAsLocalhost("http://[fd00::5]:8080/v1"), "http://[fd00::5]:8080/v1");
    assert.equal(loopbackAsLocalhost("http://127.0.0.1:8080/v1"), "http://127.0.0.1:8080/v1");
    assert.equal(loopbackAsLocalhost("not a url"), "not a url");
  });

  it("sends the same policy as a header where the host allows, and stops framing", () => {
    const lines = headersFile().trimEnd().split("\n");
    assert.equal(lines[0], "/*");
    const headers = new Map(lines.slice(1).map((line) => {
      assert.match(line, /^  [A-Za-z-]+: \S/);
      const [name, ...value] = line.trim().split(": ");
      return [name!, value.join(": ")];
    }));
    assert.equal(headers.get("Content-Security-Policy"), `${contentSecurityPolicy()}; frame-ancestors 'none'`);
    assert.equal(headers.get("X-Frame-Options"), "DENY");
    assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
    // Cloudflare Pages ignores header lines longer than 2,000 characters.
    assert.ok(lines.every((line) => line.length < 2000));
  });
});
