// Settings kept in the browser between visits: the setup choices. Documents are
// saved separately (research/store.ts); tasks are not persisted until M2.

import { browserModelFor } from "../models/catalog.ts";
import { loopbackAsLocalhost, policySource } from "./csp.ts";
import { APP_LOCALE } from "./locale.ts";
import { MIN_CONTEXT_LENGTH, SERVER_PRESETS, type ServerKind } from "./servers.ts";

/** The model test's result when the setup was saved, so it can be checked later without testing again. */
export interface LastTest {
  /** ISO time. */
  at: string;
  tokensPerSecond: number;
  /** The longest a research question could take at that speed. */
  maxTaskMinutes: number;
}

export interface ServerSettings {
  path: "local-server";
  serverKind: ServerKind;
  baseUrl: string;
  model: string;
  contextLength: number;
  /** For a server started with an API key (llama.cpp's --api-key); sent with every request. */
  apiKey?: string;
  /**
   * Whether the API key is saved in this browser for later visits. Off by default: the key is then kept
   * for this tab only (sessionStorage), and asked for again in a new one (apiKeyMissing).
   */
  rememberKey?: boolean;
  /** The server needs an API key that was not remembered and has not been given in this tab. */
  apiKeyMissing?: boolean;
  lastTest?: LastTest;
}

export interface BrowserSettings {
  path: "browser";
  /** WebLLM model ID from the catalog. */
  modelId: string;
  contextLength: number;
  lastTest?: LastTest;
}

export type Settings = ServerSettings | BrowserSettings;

/** The browser path always uses the context length the models were evaluated with. */
export const BROWSER_CONTEXT_LENGTH = 4096;

const KEY = "kovrune.settings.v1";
/** An API key that is not remembered: kept for this tab only. */
const SESSION_API_KEY = "kovrune.apiKey";

/** Validates stored settings; anything malformed is treated as absent. */
function parseLastTest(value: unknown): { lastTest?: LastTest } {
  const test = value as Partial<LastTest> | undefined;
  return test && typeof test.at === "string" && typeof test.tokensPerSecond === "number" && typeof test.maxTaskMinutes === "number"
    ? { lastTest: { at: test.at, tokensPerSecond: test.tokensPerSecond, maxTaskMinutes: test.maxTaskMinutes } }
    : {};
}

export function parseSettings(raw: string | null): Settings | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<Omit<ServerSettings, "path"> & Omit<BrowserSettings, "path">> & {
      path?: string;
      apiKeyNotSaved?: boolean;
    };
    if (value.path === "browser") {
      return typeof value.modelId === "string" && browserModelFor(value.modelId)
        ? { path: "browser", modelId: value.modelId, contextLength: BROWSER_CONTEXT_LENGTH, ...parseLastTest(value.lastTest) }
        : undefined;
    }
    // Settings saved before slice 3 have no path; they are local-server settings.
    if (
      (value.path === undefined || value.path === "local-server") &&
      typeof value.serverKind === "string" &&
      value.serverKind in SERVER_PRESETS &&
      typeof value.baseUrl === "string" &&
      typeof value.model === "string" &&
      typeof value.contextLength === "number" &&
      value.contextLength >= MIN_CONTEXT_LENGTH
    ) {
      const { serverKind, model, contextLength, apiKey } = value as Omit<ServerSettings, "path">;
      // An IPv6 loopback address is used as "localhost", which the page's connection policy can name (csp.ts).
      // Any other address a policy can't name is dropped, so the setup asks for one it can.
      const baseUrl = loopbackAsLocalhost(value.baseUrl);
      if (!policySource(baseUrl)) return undefined;
      const key = typeof apiKey === "string" && apiKey ? apiKey : undefined;
      return {
        path: "local-server",
        serverKind,
        baseUrl,
        model,
        contextLength,
        // A key saved before keys could be kept for one tab only was saved by choice: it stays remembered.
        ...(key ? { apiKey: key, rememberKey: value.rememberKey ?? true } : {}),
        ...(!key && value.apiKeyNotSaved ? { apiKeyMissing: true } : {}),
        ...parseLastTest(value.lastTest),
      };
    }
  } catch {
    // Fall through: treat as no settings.
  }
  return undefined;
}

export function loadSettings(): Settings | undefined {
  try {
    const settings = parseSettings(localStorage.getItem(KEY));
    return settings?.path === "local-server" && settings.apiKeyMissing ? withSessionKey(settings) : settings;
  } catch {
    return undefined;
  }
}

/** Settings whose API key is not remembered, with the key given earlier in this tab, if any. */
function withSessionKey(settings: ServerSettings): ServerSettings {
  let key: string | null = null;
  try {
    key = sessionStorage.getItem(SESSION_API_KEY);
  } catch {
    // Asked for again.
  }
  if (!key) return settings;
  const { apiKeyMissing: _, ...rest } = settings;
  return { ...rest, apiKey: key, rememberKey: false };
}

/**
 * What is written to localStorage: the settings, without an API key that is not to be remembered.
 * Such a key goes to sessionStorage, and the saved settings say only that the server needs one.
 */
export function storedForm(settings: Settings): Record<string, unknown> {
  if (settings.path !== "local-server") return { ...settings };
  const { apiKey, rememberKey, apiKeyMissing, ...rest } = settings;
  if (apiKey && rememberKey) return { ...rest, apiKey, rememberKey: true };
  return apiKey || apiKeyMissing ? { ...rest, apiKeyNotSaved: true } : rest;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(storedForm(settings)));
  } catch {
    // Storage can be unavailable (private windows, blocked site data); settings then last for this visit only.
  }
  try {
    if (settings.path === "local-server" && settings.apiKey && !settings.rememberKey) sessionStorage.setItem(SESSION_API_KEY, settings.apiKey);
    else sessionStorage.removeItem(SESSION_API_KEY);
  } catch {
    // The key is then asked for again after a reload.
  }
}

export function clearSettings(): void {
  try {
    sessionStorage.removeItem(SESSION_API_KEY);
  } catch {
    // Nothing to clear.
  }
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

const DRAFT_KEY = "kovrune.settings.draft";

/**
 * Keeps the last setup for the reload that "Change setup" does (csp.ts), so the
 * setup form starts from it. Per tab, in sessionStorage.
 */
export function saveDraft(settings: Settings): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(settings));
  } catch {
    // The form then starts from the defaults.
  }
}

export function loadDraft(): Settings | undefined {
  try {
    return parseSettings(sessionStorage.getItem(DRAFT_KEY));
  } catch {
    return undefined;
  }
}

const CHANGING_KEY = "kovrune.changingSetup";

/**
 * Whether this tab is changing the saved setup. The saved setup stays in use, and is
 * replaced only when a new one passes its test; meanwhile the page's connections are not
 * limited to its server (csp.ts), so the setup steps can reach another one.
 */
export function isChangingSetup(): boolean {
  try {
    return sessionStorage.getItem(CHANGING_KEY) === "1";
  } catch {
    return false;
  }
}

export function setChangingSetup(changing: boolean): void {
  try {
    if (changing) sessionStorage.setItem(CHANGING_KEY, "1");
    else sessionStorage.removeItem(CHANGING_KEY);
  } catch {
    // Without sessionStorage the flag can't survive the reload; the setup steps then start as for a first setup.
  }
}

/** "tested 26 Oct, 1.6 tokens/s (a question can take up to 24 min)". */
export function describeLastTest(test: LastTest, locale: string = APP_LOCALE): string {
  const date = new Date(test.at).toLocaleDateString(locale, { day: "numeric", month: "short" });
  const longest = test.maxTaskMinutes < 1 ? "under a minute" : `up to ${Math.round(test.maxTaskMinutes)} min`;
  return `tested ${date}, ${test.tokensPerSecond} tokens/s (a question can take ${longest})`;
}

/** Above this, the research screen's tip gives the measured time instead of "a minute or two". */
const QUICK_ANSWER_MINUTES = 3;

/**
 * How long an answer takes, for the research screen's tip. On the class 1 laptop's browser
 * path the tip said "a minute or two" under a header saying "up to 26 min".
 */
export function answerTimeTip(test: LastTest | undefined): string {
  if (!test || test.maxTaskMinutes <= QUICK_ANSWER_MINUTES) return "With a small model, an answer takes a minute or two";
  return `On this setup an answer can take up to ${Math.round(test.maxTaskMinutes)} minutes, as measured by the model test`;
}
