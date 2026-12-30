import { useEffect, useRef, useState } from "react";
import type { DeviceCapabilities } from "./device.ts";
import { BUILD, INSTRUMENTS_URL, REPO_URL } from "./build-info.ts";
import { HELP_URL } from "./help.ts";
import { describeSetup, releaseBrowserModel } from "./models.ts";
import { ResearchScreen } from "./research/ResearchScreen.tsx";
import { AnswersScreen } from "./research/AnswersScreen.tsx";
import { linkTo } from "./links.ts";
import { useSavedAnswers, useSavedDocuments } from "./research/useSavedDocuments.ts";
import { restrictConnections } from "./csp.ts";
import { pathForView, resolveRoute, routeFromPath, titleForView, type Step, type View } from "./routes.ts";
import {
  describeLastTest,
  isChangingSetup,
  loadDraft,
  loadSettings,
  saveDraft,
  saveSettings,
  setChangingSetup,
  type Settings,
} from "./settings.ts";
import { BrowserModelStep } from "./steps/BrowserModelStep.tsx";
import { DeviceStep } from "./steps/DeviceStep.tsx";
import { ApiKeyPrompt } from "./steps/ApiKeyPrompt.tsx";
import { ServerStep } from "./steps/ServerStep.tsx";
import { TestStep } from "./steps/TestStep.tsx";

/** Limits the page's connections to the known hosts and this setup's model server (csp.ts). Built pages only: the dev server's hot reloading connects elsewhere. */
export function restrictConnectionsTo(settings: Settings): void {
  if (import.meta.env.PROD) restrictConnections(settings.path === "local-server" ? settings.baseUrl : undefined);
}

const STEP_LABELS: Array<[Step[], string]> = [
  [["device"], "Your device"],
  [["server", "browser"], "Model"],
  [["test"], "Test model"],
];

export function App() {
  const [saved, setSaved] = useState<Settings | undefined>(loadSettings);
  // While the setup is being changed, the saved one stays in use but the setup steps show;
  // it is replaced only when a new setup passes its test ("Change setup", settings.ts).
  const [changing, setChanging] = useState(() => !!saved && isChangingSetup());
  const active = changing ? undefined : saved;
  const [draft, setDraft] = useState<Settings | undefined>(() => (changing ? (loadDraft() ?? saved) : (saved ?? loadDraft())));
  const [caps, setCaps] = useState<DeviceCapabilities>();
  // The screen comes from the address (routes.ts), and the address follows the screen.
  const base = import.meta.env.BASE_URL;
  const [view, setView] = useState<View>(() =>
    resolveRoute(routeFromPath(location.pathname, base), { saved: !!active, draft: !!draft, caps: false }),
  );
  const step = view.step;
  // The setup's steps, as opposed to the research screen and the Past answers page.
  const setupStep = step !== "research" && step !== "answers";
  // Kept here, not in the research screen, so documents survive re-testing the model; saved in the browser.
  const library = useSavedDocuments();
  const answers = useSavedAnswers();

  /** Shows a view and gives it its address: a new history entry, or in place of the current one. */
  const navigate = (next: View, mode: "push" | "replace" = "push") => {
    setView(next);
    const path = pathForView(next, base);
    if (path !== location.pathname) window.history[mode === "push" ? "pushState" : "replaceState"](null, "", path);
  };
  const setStep = (next: Step) => navigate({ step: next });

  // Back and Forward: show what the address asks for, if it can be shown now.
  const context = useRef({ saved: active, draft, caps });
  context.current = { saved: active, draft, caps };
  useEffect(() => {
    const show = () => {
      const now = context.current;
      const next = resolveRoute(routeFromPath(location.pathname, base), { saved: !!now.saved, draft: !!now.draft, caps: !!now.caps });
      setView(next);
      const path = pathForView(next, base);
      if (path !== location.pathname) window.history.replaceState(null, "", path);
    };
    show();
    addEventListener("popstate", show);
    return () => removeEventListener("popstate", show);
  }, [base]);

  // The setup being made survives a reload, so a reload on its test stays there (per tab, in sessionStorage).
  useEffect(() => {
    if (draft && !active) saveDraft(draft);
  }, [draft, active]);

  // A bookmarked answer that isn't saved in this browser (deleted, or saved elsewhere) opens the list.
  useEffect(() => {
    if (view.answerId && answers.store && !answers.records.some((a) => a.id === view.answerId)) {
      navigate({ step: "answers" }, "replace");
    }
  });

  // The research screen stays where it was while the answers page shows (it is only hidden), so a
  // question keeps running and the box keeps what was typed; back on it, so does the scroll position.
  const researchScroll = useRef(0);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === "research" && step !== "research") researchScroll.current = window.scrollY;
    if (shownStep.current !== "research" && step === "research") window.scrollTo(0, researchScroll.current);
    shownStep.current = step;
  }, [step]);

  // A server whose API key was not remembered asks for it before research (settings.ts).
  const keyMissing = active?.path === "local-server" && !!active.apiKeyMissing;

  const openAnswer = view.answerId ? answers.records.find((a) => a.id === view.answerId) : undefined;
  useEffect(() => {
    document.title = titleForView(view, openAnswer?.question);
  }, [view, openAnswer?.question]);

  return (
    <main>
      <header>
        <div className="title-row">
          <h1>
            <KovruneMark />
            Kovrune
          </h1>
          <nav className="title-links" aria-label="Kovrune">
            {active && (
              <a {...linkTo(step === "answers" ? { step: "research" } : { step: "answers" }, navigate)}>
                {step === "answers" ? "Research" : `Past answers${answers.records.length ? ` (${answers.records.length})` : ""}`}
              </a>
            )}
            <a href={HELP_URL} target="_blank" rel="noreferrer">
              Help
            </a>
          </nav>
        </div>
        <p className="tagline">Your documents. Your machine. Answers you can check.</p>
      </header>

      {step === "device" && !saved && !draft && (
        <section className="welcome">
          <h2>Welcome</h2>
          <p>
            Kovrune answers questions about your documents, and optionally Wikipedia and scholarly papers, with an AI model
            that runs on your computer. Every answer quotes its sources, and Kovrune checks that each quote is really there.
          </p>
          <p>Setup takes a few minutes: choose where the model runs, connect to it or download it, and test it.</p>
        </section>
      )}

      {setupStep && (
        <ol className="steps" aria-label="Setup steps">
          {STEP_LABELS.map(([ids, label]) => (
            <li key={label} aria-current={ids.includes(step) ? "step" : undefined}>
              {label}
            </li>
          ))}
        </ol>
      )}

      {changing && saved && setupStep && (
        <div className="callout current-setup" role="status">
          <p>
            <strong>Current setup:</strong> {describeSetup(saved)}
            {saved.path === "local-server" && (
              <>
                {" "}
                at <code>{saved.baseUrl}</code>
              </>
            )}
            {saved.lastTest ? `, ${describeLastTest(saved.lastTest)}` : ""}.
          </p>
          <p className="hint">It stays in use until a new setup passes its model test.</p>
          <div className="actions">
            <button
              onClick={() => {
                // A reload limits the page's connections to this setup's server again (csp.ts).
                setChangingSetup(false);
                location.assign(base);
              }}
            >
              Keep current setup
            </button>
          </div>
        </div>
      )}

      {step === "device" && (
        <DeviceStep
          onChoose={(path, detected) => {
            setCaps(detected);
            setStep(path === "browser" ? "browser" : "server");
          }}
        />
      )}
      {step === "server" && (
        <ServerStep
          initial={draft?.path === "local-server" ? draft : undefined}
          onBack={() => setStep("device")}
          onContinue={(settings) => {
            releaseBrowserModel();
            setDraft(settings);
            setStep("test");
          }}
        />
      )}
      {step === "browser" && caps && (
        <BrowserModelStep
          caps={caps}
          initial={draft?.path === "browser" ? draft : undefined}
          onBack={() => setStep("device")}
          onContinue={(settings) => {
            setDraft(settings);
            setStep("test");
          }}
        />
      )}
      {step === "test" && draft && (
        <TestStep
          settings={draft}
          // Re-testing a saved setup goes back to research: editing it needs "Change setup", which reloads (csp.ts).
          onBack={() => setStep(active ? "research" : draft.path === "browser" && caps ? "browser" : draft.path === "browser" ? "device" : "server")}
          onPassed={(result, contextLength) => {
            const tested: Settings = {
              ...draft,
              ...(draft.path === "local-server" && contextLength !== undefined ? { contextLength } : {}),
              lastTest: {
                at: new Date().toISOString(),
                tokensPerSecond: result.decodeTokensPerSecond,
                maxTaskMinutes: result.maxResearchTaskMinutes,
              },
            };
            saveSettings(tested);
            setChangingSetup(false);
            setChanging(false);
            restrictConnectionsTo(tested);
            setSaved(tested);
            setDraft(tested);
            // In place of the test's address, so Back doesn't run the test again.
            navigate({ step: "research" }, "replace");
          }}
        />
      )}
      {(step === "research" || step === "answers") && active?.path === "local-server" && active.apiKeyMissing && (
        <ApiKeyPrompt
          settings={active}
          onKey={(withKey) => {
            saveSettings(withKey);
            setSaved(withKey);
            setDraft(withKey);
          }}
          onChangeSetup={() => {
            saveDraft(active);
            setChangingSetup(true);
            location.assign(base);
          }}
        />
      )}
      {step === "answers" && active && !keyMissing && <AnswersScreen history={answers} answerId={view.answerId} navigate={navigate} />}
      {(step === "research" || step === "answers") && active && !keyMissing && (
        <div className="research-view" hidden={step !== "research"}>
          <ResearchScreen
            settings={active}
            library={library}
            history={answers}
            navigate={navigate}
            onRetest={() => {
              setDraft(active);
              setStep("test");
            }}
            onChangeSetup={() => {
              // The page's connections are limited to this setup's server; a reload lifts that for the
              // setup steps. The saved setup stays until a new one passes its test.
              saveDraft(active);
              setChangingSetup(true);
              location.assign(base);
            }}
          />
        </div>
      )}
      <footer className="build">
        {BUILD.kind === "preview" && (
          <p>
            Preview build{" "}
            <a href={`${REPO_URL}/commit/${BUILD.commit}`} target="_blank" rel="noreferrer">
              {BUILD.commit}
            </a>{" "}
            ({BUILD.date}), published from <code>main</code> by GitHub Actions. Not a signed release;{" "}
            <a href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer">
              signed releases
            </a>{" "}
            are on GitHub.
          </p>
        )}
        {BUILD.kind === "release" && (
          <p>
            <a href={`${REPO_URL}/releases/tag/${BUILD.version}`} target="_blank" rel="noreferrer">
              Kovrune {BUILD.version}
            </a>
            , built from commit {BUILD.commit} ({BUILD.date}).{" "}
            <a href={`${REPO_URL}/blob/main/docs/releases.md#check-a-release-yourself`} target="_blank" rel="noreferrer">
              Check this release
            </a>
          </p>
        )}
        <p>
          <a className="instruments" href={INSTRUMENTS_URL} target="_blank" rel="noreferrer">
            <svg className="instruments-mark" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 12 17 6.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
            </svg>
            Instruments, all apps by Bowo Prasetyo
          </a>
        </p>
      </footer>
    </main>
  );
}

/** The logo's mark (docs/brand/README.md): a K whose leg ends in a check, the same drawing as the favicon. */
function KovruneMark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" />
      <path d="M7.5 7.5v17M20.5 7.5 12.5 16l4.5 6.5 7.5-11" />
    </svg>
  );
}
