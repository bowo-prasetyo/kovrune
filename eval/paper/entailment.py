#!/usr/bin/env python3
# Paper experiment E4, step 2: an off-the-shelf entailment model as a separate verifier, on the rows from
# entailment-rows.ts. Premise: the answer's quotes, joined; hypothesis: the answer ("nli", the main setting,
# fixed before any result was seen) or the question followed by the answer ("nliQA", a variant). Writes each
# row with its [entailment, neutral, contradiction] probabilities; entailment.ts then counts the label as kept
# when entailment is the most likely class.
#
#   python3 -I eval/paper/entailment.py rows.json scored.json --model DIR
#
# DIR holds model.onnx, tokenizer.json and config.json of the model in eval/paper/README.md. Needs numpy,
# onnxruntime and tokenizers. Run with -I from outside the model's directory.
import argparse, json, time
import numpy as np, onnxruntime as ort
from tokenizers import Tokenizer

parser = argparse.ArgumentParser()
parser.add_argument("rows")
parser.add_argument("out")
parser.add_argument("--model", required=True)
args = parser.parse_args()

labels = json.load(open(f"{args.model}/config.json"))["id2label"]
assert [labels[str(i)].lower() for i in range(3)] == ["entailment", "neutral", "contradiction"], labels
tok = Tokenizer.from_file(f"{args.model}/tokenizer.json")
tok.enable_truncation(max_length=512, strategy="only_first")
sess = ort.InferenceSession(f"{args.model}/model.onnx", providers=["CPUExecutionProvider"])
names = [i.name for i in sess.get_inputs()]

def probs(premise, hypothesis):
    e = tok.encode(premise, hypothesis)
    feed = {"input_ids": np.array([e.ids], dtype=np.int64), "attention_mask": np.array([e.attention_mask], dtype=np.int64)}
    if "token_type_ids" in names:
        feed["token_type_ids"] = np.array([e.type_ids], dtype=np.int64)
    logits = sess.run(None, feed)[0][0]
    p = np.exp(logits - logits.max())
    p /= p.sum()
    return [float(x) for x in p]

rows = json.load(open(args.rows))
out = []
start = time.time()
for i, r in enumerate(rows):
    premise = " ".join(r["quotes"])
    out.append({**r, "nli": probs(premise, r["answer"]), "nliQA": probs(premise, f"{r['question'].strip()} {r['answer']}")})
    if i % 100 == 0:
        print(f"{i}/{len(rows)} ({round(time.time() - start)} s)", flush=True)
json.dump(out, open(args.out, "w"), indent=1)
print(f"{len(out)} rows written to {args.out}.")
