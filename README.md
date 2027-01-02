<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/kovrune-logo-dark.svg" />
    <img src="docs/brand/kovrune-logo.svg" alt="Kovrune" height="56" />
  </picture>
</h1>

Your documents. Your machine. Answers you can check.

Kovrune is an open-source, local-first research app. Ask a question about your own documents, and optionally Wikipedia and scholarly papers, and get an answer that quotes its sources. Kovrune checks that every quote is really in the source. The AI model runs on your computer, in the browser or on a local model server, so nothing is sent to an online AI service.

## Status

- **M0 (benchmark gate): provisional go.** See [`docs/m0-benchmark.md`](docs/m0-benchmark.md#m0-status). Help confirm it by running the benchmark on a 16 GB laptop: [issue #9](https://github.com/bowo-prasetyo/kovrune/issues/9).
- **M1 (local research agent): in progress.** See [`docs/m1-plan.md`](docs/m1-plan.md). The app runs a model in your browser or on a local model server, and answers questions about your own documents with verified quotes. It can also search Wikipedia, OpenAlex (scholarly papers, abstracts) and arXiv (preprints, read in full) when you choose to.
- **Latest release: [v0.2.3](https://github.com/bowo-prasetyo/kovrune/releases/tag/v0.2.3), a technical preview, published 2 January 2027.** With it, both models meet the target for wrong answers labelled **Quotes found** (Qwen3.5-4B 4.2%, Qwen3.5-2B 6.5%); the browser path is experimental in it ([release notes](docs/release-notes/v0.2.3.md)). The first release was [v0.1.0](https://github.com/bowo-prasetyo/kovrune/releases/tag/v0.1.0), on 2 November 2026. Security reports: [`SECURITY.md`](SECURITY.md).
- **Report mode: experimental.** Long reports built from short, checked answers, one per section ([user guide](docs/user-guide.md#write-a-report), [design](docs/report-mode.md)). A report suite measures them (`npm run bench:report`). On it, Qwen3.5-4B's reports give the facts of 9 of 23 expected sections, mostly because the plan is written without seeing the sources, and the optional introduction and conclusion are off by default ([results](eval/field/README.md#the-report-suite-0510)). It is labelled experimental in the app until it meets its [adoption bar](docs/report-mode.md#adoption-bar); re-run on harness 0.114.0, it still doesn't ([results](docs/report-mode.md#measured-against-the-bar-01140-29-november-2026)).

## Running the app

**Try the preview:** <https://kovrune.pages.dev/> in Chrome or Edge. It is built from `main` by GitHub Actions and served by Cloudflare Pages, so it is newer than the latest release and not signed. Signed releases are on the [releases page](https://github.com/bowo-prasetyo/kovrune/releases). The old address, `bowo-prasetyo.github.io/kovrune`, forwards there.

The [user guide](docs/user-guide.md) covers setup step by step, including llama.cpp on Windows with WSL, and troubleshooting. To run the app locally instead, you need Node.js 22 or newer; start it and open the address it prints:

```bash
npm ci
npm run dev
```

The setup wizard checks your device and recommends where to run the model:

- **In the browser**, on computers with a capable GPU (Apple silicon, recent NVIDIA or AMD) in a browser with WebGPU, such as Chrome or Edge. The page downloads the model once from Hugging Face (2.4 GB for the recommended Qwen3.5-4B, 1.1 GB for the lighter Qwen3.5-2B) and keeps it in the browser's storage. GPUs without 16-bit shader support get a slower 32-bit version.
- **On a local model server**, everywhere else, including laptops with integrated Intel graphics. [llama.cpp server](https://github.com/ggml-org/llama.cpp) is the supported one; Ollama is experimental. Start it with the recommended [Qwen3.5-4B (Q4_K_M)](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf):
  ```bash
  llama-server -m Qwen3.5-4B-Q4_K_M.gguf -c 4096 -np 1 --jinja --port 8080
  ```
  On an 8 GB laptop, Qwen3.5-2B is lighter but answers fewer questions correctly. If the browser and the server run on different systems (for example Windows and WSL), add `--host 0.0.0.0`.

Either way, the wizard then tests the model (about a minute on capable hardware) and saves your setup in the browser.

Then add documents (PDF, Word, PowerPoint, Excel, OpenDocument text, presentations and spreadsheets, CSV, text, Markdown or HTML), or tick Wikipedia or OpenAlex to search those too, and ask a question. Eight more sources, such as arXiv, Europe PMC and PubChem, are under **More sources**. You see each step the model takes, then the answer with the passages it quoted. Each quote is checked against your document, and the answer gets one of three verdicts:
- **✓ Backed by quotes**: every quote is word for word in its source, and every check passed: each sentence shares most of its words with a quote, with no number, unit, "not" or name the quotes don't back, and the model, reading the quoted passages again, confirms they state the answer. This proves the quotes are real, not that the answer is right; check that they answer what you asked.
- **⚠ Needs checking**: the quotes are real, but a check could not confirm that they back the whole answer: a sentence the quotes don't back, an answer too short to compare, a source that says otherwise, or the model's own check saying only partly.
- **✗ Not backed**: quotes are missing or not in their sources. For a quote that is nearly right, the closest passage in the source is shown with the differences marked.

Or **Not found in your sources**, when the model found no answer. Under each verdict, **Why** gives the precise label and which check decided it ([user guide](docs/user-guide.md#4-read-the-answer)).

Documents and answers stay on your device: they are saved in your browser, so they are still there after a reload. A question interrupted by a reload or a lost model server can continue where it stopped. **Storage and backup** shows what the browser keeps, and saves documents and answers to a backup file you can restore in any browser. An answer can be exported as Markdown, with its quotes and sources, and the papers it cites as BibTeX. Scanned PDFs without a text layer cannot be read.

Nothing you type or add is sent to an online AI service. The app's network requests are the model download (Hugging Face, plus WebLLM's runtime library from GitHub, at fixed versions checked against their SHA-256), the model server you connect it to, and, only when you tick them, Wikipedia and OpenAlex searches, arXiv and DataCite searches (both through DataCite), Europe PMC searches and full texts, and paper downloads from arxiv.org and zenodo.org.

## Later: where Kovrune is going

Research is the product today. It is the first part of a longer plan, captured in the project's motto: *Think Freely. Build Together. Stay Decentralized.* Neither of these is built, and neither is scheduled:

- **A coding agent** that proposes changes and checks them by running tests in a sandbox in the browser (milestone M2.5). On hold until usability participants ask for it.
- **Kovrune Circles:** small groups of invited peers, such as a lab or a team, who can hand tasks to each other's agents (M3 and later). Built only if interviews with researchers show demand ([`docs/circles-interviews.md`](docs/circles-interviews.md)).

Kovrune has no tokens, no blockchain and no central AI service. See [`docs/design.md`](docs/design.md) for the product definition, architecture, security model, and roadmap.

## Development

```bash
npm test                  # unit tests, evaluation set checks
npm run typecheck
npm run build             # production build of the app into dist/app
npm run checksums         # SHA-256 of every built file, to compare with a release
npm run release:verify -- SHA256SUMS   # check a release's signature
npm run bench:browser     # M0 benchmark page (WebLLM)
npm run bench:endpoint    # M0 benchmark against a local model server
npm run bench:retrieval   # the search on its own, no model needed
npm run bench:retrieval:scale   # the same search in one library of every suite's documents, and with generated ones
npm run bench:compare -- a.json b.json   # two runs task by task, with how sure the difference is
npm run bench:rescore -- a.json          # recorded answers checked and labelled again, without a model
npm run bench:baseline    # false reassurance for every suite: each one's latest recorded answers, on today's label rules
npm run bench:replay -- --base main a.json   # which tasks a code change can affect: those to run again with a model
npm run bench:rereview -- --model m a.json   # the model's check of recorded answers asked again, with a chosen prompt
npm run bench:crosscheck -- --model m a.json # the cross-check of recorded answers: the answer read in the passages, compared
npm run bench:completeness -- --model m a.json # the completeness check of recorded answers: every part of the question given
npm run bench:report      # the report suite: reports planned and written as the app does, then scored
npm run bench:reportbar -- a.json     # a report run judged against report mode's adoption bar (R6)
npm run bench:plancoverage -- a.json  # whether the plan screen's source check predicts section results, without a model
npm run bench:qasper -- --model m --split dev --count 50   # QASPER, a public benchmark: QASPER's F1 scores and Kovrune's own
npm run pin:browser-models   # re-pin the browser models' files and SHA-256 (a deliberate model update)
npm run build:redirect    # the page that forwards the old GitHub Pages address
```

Contributions follow one way of working, checked in CI: see [`CONTRIBUTING.md`](CONTRIBUTING.md). Releases are built from version tags and can be rebuilt byte for byte; see [`docs/releases.md`](docs/releases.md).

Product code lives in `src/` (`agent/`, `tools/`, `models/`, `sources/`, `documents/`, `app/`); the benchmark in `eval/` imports it, so benchmark results measure the code the app runs.

## License

[Mozilla Public License 2.0](LICENSE). The evaluation data has its own licences: our questions, made-up documents and recorded runs are also under CC BY 4.0, and the journal articles and Wikipedia extracts keep theirs (CC BY 4.0 and CC BY-SA 4.0). See [`eval/LICENSES.md`](eval/LICENSES.md).
