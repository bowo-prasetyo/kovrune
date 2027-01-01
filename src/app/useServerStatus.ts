import { useCallback, useEffect, useRef, useState } from "react";
import { listModels } from "../models/local-endpoint.ts";
import {
  describeMissingModel,
  describeServerTimeout,
  explainConnectionFailure,
  SERVER_CHECK_SECONDS,
  SERVER_RECHECK_SECONDS,
  statusAfterCheck,
  type ServerCheck,
  type ServerStatus,
} from "./servers.ts";
import type { Settings } from "./settings.ts";

export type { ServerStatus } from "./servers.ts";

/**
 * Whether a saved setup's model server answers and still offers its model. A local server needs no
 * loading, so the research screen used to say nothing until a question failed; it now checks when it
 * opens and when asked to, and quietly when the user comes back to the tab and every 30 seconds while
 * the tab is visible. In the M2 release test, **Server connected** stayed after the server was stopped,
 * because it was checked again only after a failed check. Undefined for the browser path, which loads its model.
 */
export function useServerStatus(settings: Settings): { status?: ServerStatus; recheck: () => void } {
  const server = settings.path === "local-server" ? settings : undefined;
  const [status, setStatus] = useState<ServerStatus | undefined>(server && { state: "checking" });
  const [attempt, setAttempt] = useState(0);
  // A quiet check keeps showing the last status until it has an answer, instead of "Checking the server…".
  const quiet = useRef(false);
  const recheck = useCallback(() => {
    quiet.current = false;
    setAttempt((n) => n + 1);
  }, []);
  const quietly = useCallback(() => {
    quiet.current = true;
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!server) return setStatus(undefined);
    const controller = new AbortController();
    const isQuiet = quiet.current;
    quiet.current = false;
    let timedOut = false;
    let active = true;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SERVER_CHECK_SECONDS * 1000);
    if (!isQuiet) setStatus({ state: "checking" });
    const settle = (check: ServerCheck) => active && setStatus((previous) => statusAfterCheck(previous, check, isQuiet));
    listModels(server.baseUrl, { apiKey: server.apiKey, signal: controller.signal })
      .then((found) => {
        const missing = describeMissingModel(found, server.model);
        settle(missing ? { found: "missing", message: missing } : { found: "ok" });
      })
      .catch(async (error: unknown) => {
        if (timedOut) return settle({ found: "timeout", message: describeServerTimeout(server.baseUrl) });
        if (!active) return;
        settle({ found: "unreachable", message: await explainConnectionFailure(error, server.baseUrl) });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [server?.baseUrl, server?.apiKey, server?.model, attempt]);

  // Back in the tab (most often from the terminal where the server runs), and every 30 seconds while it is visible.
  useEffect(() => {
    if (!server) return;
    const again = () => {
      if (document.visibilityState === "visible") quietly();
    };
    const every = setInterval(again, SERVER_RECHECK_SECONDS * 1000);
    addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(every);
      removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [!!server, quietly]);

  return { status, recheck };
}
