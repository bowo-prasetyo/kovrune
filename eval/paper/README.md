# Paper experiments

Scripts that rebuild the paper's tables from the recorded main runs in `eval/results/paper-v1/`, without a model.
The runs themselves were made with `bench:endpoint` (E1) and `bench:qasper` (E2) on one frozen commit:

- **Code:** bf0ea8b (harness 0.114.0, QASPER scoring 2).
- **Archive:** release paper-v1.0 on Zenodo, [10.5281/zenodo.25583363](https://doi.org/10.5281/zenodo.25583363) (all versions: [10.5281/zenodo.25583362](https://doi.org/10.5281/zenodo.25583362)): the code, these runs and scripts, and the paper's source.
- **Runtime:** llama.cpp 075e6c7, built with `-DGGML_NATIVE=OFF` (AVX2), `llama-server -c 4096 -np 1 --jinja`, thinking off.
- **Models:** unsloth Qwen3.5-2B-GGUF and Qwen3.5-4B-GGUF, Q4_K_M, as pinned in the catalog. SHA-256 of the files used:
  `Qwen3.5-2B-Q4_K_M.gguf` aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223,
  `Qwen3.5-4B-Q4_K_M.gguf` 00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4.
- **Generation:** temperature 0 (greedy), JSON-schema constrained decoding, `cache_prompt: false`, at most 8 agent steps
  of 512 tokens (1,024 after a cut-off); the paper's appendix "Inference configuration" lists the rest.
- **Machine:** 4 cores of an Intel Xeon at 2.10 GHz, 16 GB of memory.
- **E1:** every question of the 27 suites (581), split into units of at most 2 hours; constrained mode only.
- **E2:** 300 questions of the QASPER v0.3 test split, seed 1, in units of 15 to 50 questions.

Each unit is one report; `runs.ts` puts them back together per model and checks that every unit finished, that
no question was answered twice, and that the QASPER units hold exactly the sampled questions.

## Commands

| Command | Experiment | What it gives |
| --- | --- | --- |
| `npm run paper:merge -- --out DIR [--gold]` | E1, E2 | One E1 report per model, for `bench:baseline -- --results DIR` (Table 1), and one QASPER report and predictions file per model, with `--gold` the sampled questions' annotations, for the official evaluator (Table 2). `eval/results/paper-v1/merged/` holds its QASPER output and the baseline table. |
| `npm run paper:ablation` | E3 | False reassurance with the three verification layers added one at a time (Table 4), from `layers.ts`. |
| `npm run paper:entailment-rows -- --out rows.json` | E4 | Every answer labelled "Backed by quotes", with its question, quotes and whether it is right. |
| `python3 -I eval/paper/entailment.py rows.json scored.json --model DIR` | E4 | The entailment model's probabilities for each row (below). |
| `npm run paper:entailment [-- scored.json] [--variant nliQA]` | E4 | What the entailment model would catch and cost, per set and model. With no file, it reads the recorded scores in `eval/results/paper-v1/fixes/entailment-scores.json` (no text: set, model, right or wrong, the probabilities, and a hash of question and answer), so it needs no model. |
| `npm run paper:suite-table -- --out paper/tables/e1-suites.tex` | E1 | The per-suite table of the paper's appendix. |
| `npm run paper:paths -- --out paper/tables/backing-paths.tex [--examples]` | E1, E2 | Every backed answer split by how layer 2 backed it (sentence rule, short-answer rule, model check alone), with how many are wrong. |
| `npm run paper:blind-sample -- --key eval/results/paper-v1/errors/blind-sample.tsv [--sheet OUT.json]` | E2 | The random sample of 60 backed QASPER answers (seed 1, stratified by model, shuffled) for a human check of the AI judge's labels. The key has no text or labels; `--sheet` writes the QASPER text for the labelling sheet, outside the repository. |
| `npm run paper:agreement [-- --adjudicated FILE]` | E2 | The human check of the AI judge: agreement, Cohen's kappa and false reassurance on the blind sample, with Wilson and paper-clustered intervals, from `blind-sample-human.tsv` and `qasper-backed-handcheck.tsv`. |
| `npm run paper:truncation` | E2 | How far the AI judge's cut inputs (answers over 400 characters, references over 220) could move its QASPER false reassurance: the cut rows per model, split by label, the two extremes, and the author's disagreement with the judge on cut and other sample rows. Reads the QASPER test split. |
| `npm run paper:majority` | E2 | The QASPER answers re-scored with the annotators' majority instead of any one annotator. |
| `npm run paper:fixes -- rows.json [--judge verdicts.json ...]` | Fixes | What each cheap check (`fix-checks.ts`) and the model's own judgement would catch and cost, per set and model. |
| `npm run paper:judge -- rows.json --model M --out verdicts.json` | Fixes | Asks model M, through a llama.cpp server, whether each of its labelled answers answers the question. The recorded verdicts are in `eval/results/paper-v1/fixes/`. |

Check the QASPER scores against the authors' evaluator:

```bash
python3 -I eval/qasper/data/qasper_evaluator.py --predictions DIR/e2-qasper-test-qwen3.5-4b-q4km-pred.jsonl --gold DIR/e2-qasper-test-gold.json
```

## Layers in E3

`layers.ts` labels each saved answer four ways, the layers cumulative:

1. **No checks:** the model said it found an answer and gave at least one quote.
2. **Quote match** (layer 1, `src/agent/evidence.ts`): every quote is in its source.
3. **Sentence support** (layer 2, `src/agent/support.ts`): the word checks pass, with their contradiction and off-question rules.
4. **Model check** (layer 3): the app's own label, using the model's recorded check. For E1 it is re-scored as `bench:baseline` does; for QASPER it is the saved label, and the script stops if its counts differ from the report's summary.

An answer is right only with a verified quote (task scoring and Kovrune's QASPER score), so with no checks a made-up quote counts as a wrong labelled answer.

## Entailment model in E4

[MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli](https://huggingface.co/MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli) at revision `b3546ea6b0346eb6f8d5d68b13c7dc6d0376b3d7`, the repository's own ONNX export, run on the CPU with onnxruntime 1.32.0, tokenizers 0.22.2 and numpy 2.5.5:

| File (in the model repository) | SHA-256 |
| --- | --- |
| `onnx/model.onnx` | `9f304954c0c3ed1eda620eecd8747f3f79f98e47d7593baf3160b0fef5e3bfbd` |
| `tokenizer.json` | `7aa118770f066a74530d161c7d0b994d0629cc0ff3a0df213f184192773f960a` |
| `config.json` | `7f9d420b616691c5b575bab8839719aefbddc656d8e1316519414b097ce43e3d` |

Download the three files into one directory, outside the repository, and pass it as `--model`. Premise: the answer's quotes, joined with spaces, cut to 512 tokens from the premise's end; hypothesis: the answer (the main setting, chosen before any result was seen) or the question followed by the answer (`nliQA`). The label is kept when entailment is the most likely of the three classes. About 4 minutes for 739 answers on the machine above.
