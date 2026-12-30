// A browser benchmark run's progress, saved after each task, so a reload, a locked screen or a lost GPU
// costs at most the task that was running (eval/browser/main.ts). Kept in IndexedDB: a run's recorded
// replies can outgrow localStorage.

import type { SelfCheckResult } from "../../src/agent/self-check.ts";
import type { TaskResult } from "../harness/benchmark.ts";
import type { BrowserRunOptions } from "./main.ts";

export interface SavedRun {
  harnessVersion: string;
  /** ISO time the run first started. */
  startedAt: string;
  options: BrowserRunOptions;
  /** The first session's self-check, which the report keeps. */
  selfCheck?: SelfCheckResult;
  /** Task runs in the order they finished. */
  results: TaskResult[];
  /** Task runs the selection holds in all. */
  total: number;
}

const DB = "kovrune-bench";
const STORE = "progress";
const KEY = "current";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = use(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const loadRun = (): Promise<SavedRun | undefined> => withStore("readonly", (store) => store.get(KEY) as IDBRequest<SavedRun | undefined>);
export const saveRun = async (run: SavedRun): Promise<void> => void (await withStore("readwrite", (store) => store.put(run, KEY)));
export const clearRun = async (): Promise<void> => void (await withStore("readwrite", (store) => store.delete(KEY)));

/**
 * Keeps the screen on while a run goes (the Screen Wake Lock API), so the display doesn't sleep and the
 * computer doesn't lock after its idle time. The browser drops the lock when the tab is hidden, so it is
 * asked for again when the tab shows. Returns a function that lets the screen sleep again.
 */
export function keepScreenOn(log: (line: string) => void): () => void {
  type Sentinel = { release(): Promise<void> };
  const wakeLock = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<Sentinel> } }).wakeLock;
  if (!wakeLock) {
    log("This browser can't keep the screen on: turn off screen sleep and the lock screen in the system settings for the run.");
    return () => {};
  }
  let sentinel: Sentinel | undefined;
  let active = true;
  const request = () =>
    wakeLock.request("screen").then(
      (s) => {
        if (active) sentinel = s;
        else void s.release();
      },
      (error) => log(`Couldn't keep the screen on (${error instanceof Error ? error.message : String(error)}). Keep this tab in front.`),
    );
  const onVisible = () => {
    if (document.visibilityState === "visible" && active) void request();
  };
  void request();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    active = false;
    document.removeEventListener("visibilitychange", onVisible);
    void sentinel?.release();
  };
}
