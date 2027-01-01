import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { recommendPath } from "../src/app/device.ts";
import { INSTRUMENTS_URL, isPublicHttpsPage } from "../src/app/build-info.ts";
import { accessState, addressSpaceOf, describeBlockedAccess } from "../src/app/local-access.ts";
import { describeConnectionError, describeMissingModel, describeServerTimeout, modelLabel, SERVER_PRESETS, statusAfterCheck } from "../src/app/servers.ts";
import { CRASH_RECOVERY } from "../src/app/help.ts";
import { slowModelAdvice } from "../src/app/models.ts";
import { answerTimeTip, describeLastTest, parseSettings, storedForm } from "../src/app/settings.ts";
import { formatDateTime } from "../src/app/locale.ts";
import { listModels, LocalEndpointModel } from "../src/models/local-endpoint.ts";

describe("device advisor", () => {
  it("recommends a local server without WebGPU or 16-bit shaders", () => {
    assert.equal(recommendPath({ webgpu: false }).path, "local-server");
    assert.equal(recommendPath({ webgpu: true, shaderF16: false, vendor: "apple" }).path, "local-server");
  });

  it("recommends a local server on the M0 class 1 laptop (Intel Gen 9 with shader-f16)", () => {
    const advice = recommendPath({ webgpu: true, shaderF16: true, vendor: "intel", architecture: "gen-9", maxBufferMiB: 2048 });
    assert.equal(advice.path, "local-server");
    assert.match(advice.reason, /Intel/);
  });

  it("says browser models ran slowly and stopped the GPU on integrated Intel graphics (gen-12lp)", () => {
    // The owner's laptop ran the 4B at 3 tokens/s in the browser, against 5.5 with llama.cpp, and all three browser models stopped its GPU.
    const advice = recommendPath({ webgpu: true, shaderF16: true, vendor: "intel", architecture: "gen-12lp", maxBufferMiB: 2048 });
    assert.equal(advice.path, "local-server");
    assert.match(advice.reason, /ran slowly[\s\S]*3 tokens\/s[\s\S]*5\.5 with a local server[\s\S]*all three browser models made the GPU stop responding[\s\S]*A local server ran Qwen3\.5-4B and Qwen3\.5-2B there without trouble\./);
    assert.doesNotMatch(advice.reason, /broken output/);
  });

  it("counts discrete Intel Arc GPUs as untested, not as integrated graphics", () => {
    for (const architecture of ["gen-12hp", "xe-2hpg"]) {
      const advice = recommendPath({ webgpu: true, shaderF16: true, vendor: "intel", architecture, maxBufferMiB: 2048 });
      assert.equal(advice.path, "local-server");
      assert.match(advice.reason, /has not been tested on this GPU/);
    }
  });

  it("recommends the browser on capable GPUs", () => {
    for (const vendor of ["apple", "nvidia", "AMD"]) {
      assert.equal(recommendPath({ webgpu: true, shaderF16: true, vendor, maxBufferMiB: 4096 }).path, "browser", vendor);
    }
  });

  it("stays conservative for unknown GPUs and small buffers", () => {
    assert.equal(recommendPath({ webgpu: true, shaderF16: true, vendor: "qualcomm" }).path, "local-server");
    assert.equal(recommendPath({ webgpu: true, shaderF16: true }).path, "local-server");
    assert.equal(recommendPath({ webgpu: true, shaderF16: true, vendor: "nvidia", maxBufferMiB: 256 }).path, "local-server");
  });
});

describe("server presets", () => {
  it("turns thinking off the way each server expects", () => {
    assert.deepEqual(SERVER_PRESETS["llama.cpp"].extraBody, { chat_template_kwargs: { enable_thinking: false } });
    assert.deepEqual(SERVER_PRESETS.ollama.extraBody, { reasoning_effort: "none" });
  });

  it("supports only llama.cpp officially (decision D2)", () => {
    assert.deepEqual(
      Object.values(SERVER_PRESETS)
        .filter((p) => p.support === "supported")
        .map((p) => p.kind),
      ["llama.cpp"],
    );
  });

  it("shows model file names instead of full paths", () => {
    assert.equal(modelLabel("/home/me/models/Qwen3.5-4B-Q4_K_M.gguf"), "Qwen3.5-4B-Q4_K_M.gguf");
    assert.equal(modelLabel("C:\\models\\qwen.gguf"), "qwen.gguf");
    assert.equal(modelLabel("hf.co/unsloth/Qwen3.5-2B-GGUF:Q4_K_M"), "Qwen3.5-2B-GGUF:Q4_K_M");
    assert.equal(modelLabel("qwen3:8b"), "qwen3:8b");
  });

  it("explains network failures in plain language", () => {
    assert.match(describeConnectionError(new TypeError("Failed to fetch"), "http://127.0.0.1:8080/v1"), /Couldn't reach http:\/\/127\.0\.0\.1:8080\/v1/);
    assert.equal(describeConnectionError(new Error("Server returned 500: boom"), "x"), "Server returned 500: boom");
  });
});

describe("settings", () => {
  const valid = { serverKind: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", model: "qwen", contextLength: 4096 };

  it("accepts valid settings", () => {
    assert.deepEqual(parseSettings(JSON.stringify(valid)), { path: "local-server", ...valid });
  });

  it("treats missing or malformed settings as absent", () => {
    assert.equal(parseSettings(null), undefined);
    assert.equal(parseSettings("{not json"), undefined);
    assert.equal(parseSettings(JSON.stringify({ ...valid, serverKind: "cloud" })), undefined);
    assert.equal(parseSettings(JSON.stringify({ ...valid, contextLength: 512 })), undefined);
    assert.equal(parseSettings(JSON.stringify({ ...valid, model: 3 })), undefined);
  });
});

describe("listModels", () => {
  it("reads model IDs from an OpenAI-compatible /models response", async () => {
    let url = "";
    const fetchImpl = (async (input: string) => {
      url = input;
      return Response.json({ object: "list", data: [{ id: "qwen3.5-4b" }, { id: 42 }, { id: "other" }] });
    }) as typeof fetch;
    assert.deepEqual(await listModels("http://127.0.0.1:8080/v1/", { fetchImpl }), ["qwen3.5-4b", "other"]);
    assert.equal(url, "http://127.0.0.1:8080/v1/models");
  });

  it("reports HTTP errors with the server's message", async () => {
    const fetchImpl = (async () => new Response("not here", { status: 404 })) as typeof fetch;
    await assert.rejects(listModels("http://x/v1", { fetchImpl }), /404: not here/);
  });
});

describe("architecture", () => {
  it("keeps product code independent of the benchmark", async () => {
    const files: string[] = [];
    async function walk(dir: string) {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path);
      }
    }
    await walk("src");
    for (const file of files) {
      const source = await readFile(file, "utf8");
      assert.doesNotMatch(source, /from\s+["'][^"']*\beval\//, `${file} imports from eval/`);
    }
  });
});

describe("preview site", () => {
  it("knows when the page is on the public web", () => {
    assert.equal(isPublicHttpsPage({ protocol: "https:", hostname: "bowo-prasetyo.github.io" }), true);
    assert.equal(isPublicHttpsPage({ protocol: "http:", hostname: "localhost" }), false);
    assert.equal(isPublicHttpsPage({ protocol: "https:", hostname: "localhost" }), false);
  });

  it("explains the browser's local network permission on the public site", () => {
    const error = new TypeError("Failed to fetch");
    assert.match(describeConnectionError(error, "http://127.0.0.1:8080/v1", true), /"Apps on device" to Allow/);
    assert.doesNotMatch(describeConnectionError(error, "http://127.0.0.1:8080/v1", false), /Apps on device/);
  });

  it("explains how to reach a model server on another computer", () => {
    const error = new TypeError("Failed to fetch");
    const lan = describeConnectionError(error, "http://192.168.1.20:8080/v1", true);
    assert.match(lan, /"Local network access" to Allow/);
    assert.match(lan, /--host 0\.0\.0\.0/);
    assert.doesNotMatch(lan, /Apps on device/);
    assert.match(describeConnectionError(error, "http://desktop.local:8080/v1", true), /"Local network access"/);
    assert.match(describeConnectionError(error, "http://desktop.lan:8080/v1", true), /only by its IP address .* or a name ending in \.local/);
    assert.doesNotMatch(describeConnectionError(error, "http://desktop.lan:8080/v1", false), /IP address/);
    assert.doesNotMatch(describeConnectionError(error, "https://models.example.org/v1", true), /IP address/);
  });
});

describe("local network permission", () => {
  it("tells this computer from the local network", () => {
    assert.equal(addressSpaceOf("http://127.0.0.1:8080/v1"), "loopback");
    assert.equal(addressSpaceOf("http://localhost:11434/v1"), "loopback");
    assert.equal(addressSpaceOf("http://[::1]:8080/v1"), "loopback");
    assert.equal(addressSpaceOf("http://192.168.1.20:8080/v1"), "local");
    assert.equal(addressSpaceOf("http://172.28.144.1:8080/v1"), "local", "a WSL address");
    assert.equal(addressSpaceOf("https://example.com/v1"), undefined);
  });

  it("reads the permission under the names Chrome has used, ignoring unknown ones", async () => {
    const asked: string[] = [];
    const permissions = {
      query: async ({ name }: { name: string }) => {
        asked.push(name);
        if (name === "loopback-network") throw new TypeError("not a valid permission name");
        return { state: "denied" };
      },
    };
    assert.equal(await accessState("loopback", permissions), "denied");
    assert.deepEqual(asked, ["loopback-network", "local-network-access"]);
    assert.equal(await accessState("loopback", { query: async () => Promise.reject(new TypeError("x")) }), undefined);
  });

  it("names the setting to change: Apps on device for 127.0.0.1", () => {
    // The class 1 preview check: "Permission was denied for this request to access the `loopback` address space".
    const message = describeBlockedAccess("loopback", "denied")!;
    assert.match(message, /blocking this site from reaching servers on this computer/);
    assert.match(message, /"Apps on device" to Allow/);
    assert.match(describeBlockedAccess("local", "prompt")!, /"Local network access"/);
    assert.equal(describeBlockedAccess("loopback", "granted"), undefined);
    assert.equal(describeBlockedAccess("loopback", undefined), undefined);
  });
});

describe("slow model advice", () => {
  const server = { path: "local-server", serverKind: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", contextLength: 4096 } as const;

  it("says nothing when a research question takes under ten minutes", () => {
    assert.equal(slowModelAdvice({ ...server, model: "Qwen3.5-4B-Q4_K_M.gguf" }, 7.2), undefined);
  });

  it("names the usual cause, and the lighter model when there is one", () => {
    const slow4b = slowModelAdvice({ ...server, model: "Qwen3.5-4B-Q4_K_M.gguf" }, 24.2)!;
    assert.match(slow4b, /up to 24 minutes.*large spreadsheets.*Qwen3\.5-2B.*Switch models.*WSL/);
    const slow2b = slowModelAdvice({ ...server, model: "/models/Qwen3.5-2B-Q4_K_M.gguf" }, 12)!;
    assert.doesNotMatch(slow2b, /Qwen3\.5-2B/);
    const browser = slowModelAdvice({ path: "browser", modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 }, 15)!;
    assert.match(browser, /choose Qwen3\.5-2B/);
    assert.doesNotMatch(browser, /WSL/);
  });

  it("suggests a local server, not Qwen3.5-2B, in the browser on integrated Intel graphics, where the 2B stopped the GPU too", () => {
    const b4 = { path: "browser", modelId: "Qwen3.5-4B-q4f16_1-MLC", contextLength: 4096 } as const;
    const intel = slowModelAdvice(b4, 15, true)!;
    assert.doesNotMatch(intel, /choose Qwen3\.5-2B/);
    assert.match(intel, /Or use a local model server: on a laptop with integrated Intel graphics it ran Qwen3\.5-4B at 5\.5 tokens\/s, against about 3 in the browser, and Qwen3\.5-2B at 8\.4 \(Set up llama\.cpp in the user guide\)\.$/);
    // The 2B in the browser on such graphics gets the same advice.
    assert.match(slowModelAdvice({ ...b4, modelId: "Qwen3.5-2B-q4f16_1-MLC" }, 12, true)!, /Or use a local model server/);
    // Other GPUs, and an undetected one, keep the 2B suggestion; a local server is unaffected by the GPU.
    assert.match(slowModelAdvice(b4, 15, false)!, /choose Qwen3\.5-2B/);
    assert.match(slowModelAdvice(b4, 15, undefined)!, /choose Qwen3\.5-2B/);
    assert.match(slowModelAdvice({ ...server, model: "Qwen3.5-4B-Q4_K_M.gguf" }, 24.2, true)!, /switch the server to Qwen3\.5-2B/);
  });
});

describe("API key for a model server", () => {
  const saved = { path: "local-server", serverKind: "llama.cpp", baseUrl: "http://192.168.1.20:8080/v1", model: "qwen", contextLength: 4096 };

  it("is kept only for the tab unless remembered, and a key saved before that stays remembered", () => {
    const server = { ...saved, path: "local-server" as const, serverKind: "llama.cpp" as const };
    // Not remembered: the saved form has no key, only that the server needs one.
    const tabOnly = storedForm({ ...server, apiKey: "s3cret", rememberKey: false });
    assert.equal(JSON.stringify(tabOnly).includes("s3cret"), false);
    assert.deepEqual(parseSettings(JSON.stringify(tabOnly)), { ...saved, apiKeyMissing: true });
    // Remembered: saved and read back.
    const remembered = storedForm({ ...server, apiKey: "s3cret", rememberKey: true });
    assert.deepEqual(parseSettings(JSON.stringify(remembered)), { ...saved, apiKey: "s3cret", rememberKey: true });
    // A still-missing key stays missing when the setup is saved again (a model re-test).
    assert.deepEqual(parseSettings(JSON.stringify(storedForm({ ...server, apiKeyMissing: true }))), { ...saved, apiKeyMissing: true });
    assert.deepEqual(storedForm(server), server, "no key: nothing about one");
    // Saved by an earlier version, which always saved the key.
    assert.deepEqual(parseSettings(JSON.stringify({ ...saved, apiKey: "s3cret" })), { ...saved, apiKey: "s3cret", rememberKey: true });
  });

  it("uses localhost for a saved [::1] address, and drops a setup whose address a policy can't name", () => {
    assert.equal((parseSettings(JSON.stringify({ ...saved, baseUrl: "http://[::1]:8080/v1" })) as { baseUrl: string }).baseUrl, "http://localhost:8080/v1");
    assert.equal(parseSettings(JSON.stringify({ ...saved, baseUrl: "http://[fd00::5]:8080/v1" })), undefined);
  });

  it("an empty or malformed key is left out", () => {
    assert.equal("apiKey" in parseSettings(JSON.stringify({ ...saved, apiKey: "" }))!, false);
    assert.equal("apiKey" in parseSettings(JSON.stringify({ ...saved, apiKey: 42 }))!, false);
  });

  it("is sent with every request the app makes", async () => {
    const seen: Array<string | null> = [];
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("authorization"));
      return new Response(JSON.stringify({ data: [{ id: "qwen" }] }), { status: 200 });
    }) as typeof fetch;
    await listModels(saved.baseUrl, { apiKey: "s3cret", fetchImpl });
    const model = new LocalEndpointModel({ baseUrl: saved.baseUrl, model: "qwen", contextLength: 4096, apiKey: "s3cret", fetchImpl });
    for await (const _chunk of model.generate({ messages: [{ role: "user", content: "hi" }], maxTokens: 4 })) {
      // The fake answers with JSON, not a stream; only the request matters here.
    }
    assert.deepEqual(seen, ["Bearer s3cret", "Bearer s3cret"]);
  });

  it("explains a refused request", () => {
    const message = describeConnectionError(new Error('Server returned 401: {"error":{"message":"Invalid API Key"}}'), saved.baseUrl);
    assert.match(message, /refused the request \(401\).*needs an API key.*--api-key/);
  });

  it("explains a 503 from a server that is stopping, loading or busy", () => {
    // The M2 release test: llama.cpp stopped with Ctrl+C mid-question showed its JSON as it came.
    const stopping = describeConnectionError(
      new Error('Endpoint returned 503: {"error":{"code":503,"message":"server is shutting down","type":"unavailable_error"}}'),
      saved.baseUrl,
    );
    assert.match(stopping, /^The model server stopped while answering\. Start it again, then try again/);
    assert.doesNotMatch(stopping, /\{|unavailable_error/);
    const loading = describeConnectionError(new Error('Endpoint returned 503: {"error":{"code":503,"message":"Loading model","type":"unavailable_error"}}'), saved.baseUrl);
    assert.match(loading, /still loading the model.*listening on/);
    assert.equal(
      describeConnectionError(new Error('Endpoint returned 503: {"error":"Model is busy"}'), saved.baseUrl),
      `The model server at ${saved.baseUrl} is busy or unavailable (503: Model is busy). Check its terminal, then try again.`,
    );
    assert.equal(
      describeConnectionError(new Error("Endpoint returned 503: Service Unavailable"), saved.baseUrl),
      `The model server at ${saved.baseUrl} is busy or unavailable (503: Service Unavailable). Check its terminal, then try again.`,
    );
    assert.equal(describeConnectionError(new Error("Endpoint returned 503: "), saved.baseUrl), `The model server at ${saved.baseUrl} is busy or unavailable (503). Check its terminal, then try again.`);
  });
});

describe("the server status line", () => {
  const ok = { state: "ok" } as const;
  const down = { found: "unreachable", message: "Couldn't reach it." } as const;
  const slow = { found: "timeout", message: "It didn't answer within 5 seconds." } as const;

  it("turns from connected to not ready as soon as a quiet check can't reach the server", () => {
    // The M2 release test: Server connected stayed after llama.cpp was stopped.
    assert.deepEqual(statusAfterCheck(ok, down, true), { state: "problem", message: "Couldn't reach it." });
    assert.deepEqual(statusAfterCheck(ok, { found: "missing", message: "No model." }, true), { state: "problem", message: "No model." });
  });

  it("keeps connected when only a quiet check is slow, but reports a slow check the user asked for", () => {
    assert.equal(statusAfterCheck(ok, slow, true), ok, "a busy laptop can be slow to list its models");
    assert.deepEqual(statusAfterCheck(ok, slow, false), { state: "problem", message: slow.message });
    assert.deepEqual(statusAfterCheck({ state: "checking" }, slow, true), { state: "problem", message: slow.message }, "never connected");
  });

  it("turns back to connected when the server answers again", () => {
    assert.deepEqual(statusAfterCheck({ state: "problem", message: "x" }, { found: "ok" }, true), ok);
  });
});

describe("the last model test", () => {
  const saved = { path: "local-server", serverKind: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", model: "qwen", contextLength: 4096 } as const;
  const lastTest = { at: "2026-10-26T05:10:00.000Z", tokensPerSecond: 1.6, maxTaskMinutes: 24.2 };

  it("is saved with the setup, and ignored when malformed", () => {
    assert.deepEqual(parseSettings(JSON.stringify({ ...saved, lastTest })), { ...saved, lastTest });
    assert.deepEqual(parseSettings(JSON.stringify({ path: "browser", modelId: "Qwen3.5-2B-q4f32_1-MLC", lastTest })), {
      path: "browser",
      modelId: "Qwen3.5-2B-q4f32_1-MLC",
      contextLength: 4096,
      lastTest,
    });
    assert.deepEqual(parseSettings(JSON.stringify({ ...saved, lastTest: { at: "x" } })), saved);
    assert.deepEqual(parseSettings(JSON.stringify({ ...saved, lastTest: null })), saved);
  });

  it("is described for the setup summary", () => {
    assert.equal(describeLastTest(lastTest, "en-GB"), "tested 26 Oct, 1.6 tokens/s (a question can take up to 24 min)");
    assert.match(describeLastTest({ ...lastTest, maxTaskMinutes: 0.4 }, "en-GB"), /can take under a minute\)$/);
    // The page is English, so the date is too, whatever the browser's language (the owner's showed "11月12日").
    assert.equal(describeLastTest(lastTest), "tested 26 Oct, 1.6 tokens/s (a question can take up to 24 min)");
  });

  it("gives the measured answer time in the research tip when it is long", () => {
    // Class 1 laptop, browser path: the tip said "a minute or two" under a header saying "up to 26 min".
    const at = "2026-11-12T04:20:00Z";
    assert.equal(answerTimeTip({ at, tokensPerSecond: 3, maxTaskMinutes: 25.8 }), "On this setup an answer can take up to 26 minutes, as measured by the model test");
    assert.equal(answerTimeTip({ at, tokensPerSecond: 40, maxTaskMinutes: 1.5 }), "With a small model, an answer takes a minute or two");
    assert.equal(answerTimeTip(undefined), "With a small model, an answer takes a minute or two");
  });

  it("writes dates the English way whatever the browser's language", () => {
    assert.match(formatDateTime("2026-11-12T04:26:00Z"), /^12 Nov 2026, \d\d:26$/);
  });
});

describe("model server check on the research screen", () => {
  it("says when the server no longer offers the setup's model", () => {
    // UX audit: with the server stopped or restarted with another model, the research screen said
    // "tested Nov 3" and nothing else until a question failed.
    assert.equal(describeMissingModel(["/models/Qwen3.5-4B-Q4_K_M.gguf"], "/models/Qwen3.5-4B-Q4_K_M.gguf"), undefined);
    assert.equal(
      describeMissingModel(["/models/Qwen3.5-2B-Q4_K_M.gguf"], "/models/Qwen3.5-4B-Q4_K_M.gguf"),
      "The model server is running, but no longer offers Qwen3.5-4B-Q4_K_M.gguf, the model this setup was tested with. It offers Qwen3.5-2B-Q4_K_M.gguf. Start the server with that model again, or use Change setup to test another.",
    );
    assert.match(describeMissingModel([], "qwen3.5:4b")!, /It offers no models\./);
  });

  it("says a slow server may still be starting", () => {
    assert.match(describeServerTimeout("http://127.0.0.1:8080/v1"), /^http:\/\/127\.0\.0\.1:8080\/v1 didn't answer within 5 seconds\. .*still be starting/);
  });
});

describe("page shown after a crash", () => {
  it("says what a reload keeps", () => {
    // UX audit: it said "documents you added need adding again", from before documents were saved.
    assert.doesNotMatch(CRASH_RECOVERY, /adding again/);
    assert.match(CRASH_RECOVERY, /documents and saved answers are kept/);
    assert.match(CRASH_RECOVERY, /can continue where it stopped/);
  });
});

describe("the link to Instruments", () => {
  it("is a plain link to the page of all Bowo Prasetyo's apps, with no tracking parameters", () => {
    const url = new URL(INSTRUMENTS_URL);
    assert.equal(url.href, "https://bowo-prasetyo.github.io/projects/");
    assert.equal(url.search, "");
  });
});
