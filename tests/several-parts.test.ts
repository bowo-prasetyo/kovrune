import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asksSeveralParts } from "../src/agent/completeness.ts";
import { labelledQuotesFound } from "../src/agent/support.ts";
import { describeStatus } from "../src/app/research/trace.ts";

describe("questions that ask for more than one thing (harness 0.128.0)", () => {
  it("finds the two-part questions Qwen3.5-2B's checks passed half-answered or wrong", () => {
    for (const question of [
      "How much did the Tessel Foundation spend on security audits in 2024, and who reported the LumenDB security advisory published that year?",
      "From where does the browser path download its model, and which button frees the space that download takes?",
      'Under the MPL-2.0, what is a "Larger Work", and under which terms may I distribute one?',
      "In the reverse reaction of BmMDH2, what did ADP-ribose change the KM from and to?",
      "With catalyst 3, what yield and enantiomeric ratio did the allenylation of benzaldehyde with propargyltrichlorosilane give?",
      "In the totem-pole PFC paper's measured performance table, what were the efficiency and the THD at 20% load?",
      "Which bacterial and parasitic pathogens were the IL-10-deficient chickens experimentally challenged with?",
      "In the photoredox arylation of 1-isocyano-4-methylbenzene with diphenyliodonium triflate, what yields of benzamide 2aa did fac-Ir(ppy)3 and [Ru(bpy)3](PF6)2 give?",
      "What IC50 values did ADP-ribose show for BmMDH1 and BmMDH2?",
      "Compare the default page or block size of LumenDB 3.x and Cobble.",
      "At what level was the PSU-3K3 tested for electrical fast transients, and with what result?",
    ]) {
      assert.ok(asksSeveralParts(question), question);
    }
  });

  it("does not count an 'and' inside a name or a condition as a second question", () => {
    for (const question of [
      "In the VESSEL crossover trial, how did 24-hour brachial systolic blood pressure change after the cruciferous vegetable diet compared with the root and squash vegetable diet?",
      "The user guide gives speeds for a laptop with 8 GB of memory and integrated Intel graphics. Which reference hardware class in the design is that?",
      "How much piperaquine did each dihydroartemisinin–piperaquine tablet contain in the trial in pregnant women living with HIV in Kenya and Malawi?",
      "Did IL10-deficient chickens develop spontaneous colitis, as IL10-deficient mice and humans do?",
      "What was LumenDB 3.1's random-read throughput in Priya Raman's benchmark? Account for any later corrections.",
      "Which university did Ada Lovelace graduate from?",
      "How to create an activity edge?",
    ]) {
      assert.ok(!asksSeveralParts(question), question);
    }
  });

  it("takes the Quotes found label, and says why", () => {
    const confirmed = { judged: 2, backed: 2, review: "yes" as const, completeness: { complete: true } };
    assert.equal(labelledQuotesFound("verified", [{ verified: true }], confirmed), true);
    assert.equal(labelledQuotesFound("verified", [{ verified: true }], { ...confirmed, severalParts: true }), false);
    // Without the review, as for an answer the word checks alone would label.
    assert.equal(labelledQuotesFound("verified", [{ verified: true }], { judged: 2, backed: 2, severalParts: true }), false);

    const label = describeStatus("verified", [{ verified: true }], { ...confirmed, severalParts: true });
    assert.equal(label.label, "Quotes found, answer not confirmed");
    assert.equal(label.severity, "check");
    assert.match(label.detail, /asks for more than one thing/);
    assert.match(label.detail, /Check that the answer gives each part/);
    // A "no" from the review still says so, rather than the two-part reason.
    assert.match(describeStatus("verified", [{ verified: true }], { ...confirmed, review: "no", severalParts: true }).detail, /the model said they do not/);
  });
});
