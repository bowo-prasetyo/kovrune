# M1 usability test

The protocol for the usability test in [M1 slice 4](m1-plan.md#slices). It checks two M1 acceptance criteria:

- **5. Usability:** at least 3 of 5 test users complete setup and one research task without help.
- **1. Time to first answer** under 15 minutes, including setup.

## Participants

Recruit 3–5 people who haven't used Kovrune, from the first audience in [`design.md` §1.4](design.md#14-target-users): **technical researchers**, that is, researchers and developers who are comfortable with a terminal. Each should have installed software from the command line before, for example R or Python packages, or a developer tool. They don't need to have run a model server.

Aim for a mix:

- at least one on a **class 1** laptop (8 GB of memory, integrated graphics), who will use the local-server path;
- at least one on a **class 2** machine (Apple silicon, or a recent NVIDIA or AMD GPU), who will use the browser path. This also covers the open slice 3 check;
- at least two researchers who use a terminal but don't develop software for a living, such as scientists who work in R or Python.

Each person brings a PDF of their own (a report, manual or paper with selectable text) and knows one question it answers.

Invitation texts, in English and Japanese, are in [`tester-invitation.md`](tester-invitation.md).

**When.** The sessions are run as participants become available, and at the latest in the beta phase, once the product is feature complete ([`design.md` §12](design.md#12-roadmap), revision 5.3). They have no deadline. Development continues meanwhile, so sessions may run on different builds.

## Session

Each session takes about 45 minutes, in person or over a screen share. One moderator also takes notes.

**Before the first session:**
- **Record the build.** Development continues between sessions, so the preview may change from one session to the next. Record the commit shown at the bottom of the page on each results sheet, and compare sessions on different builds with care, above all where a screen they use changed in between.

**Before each session:**
- **Start fresh.** On a computer used for an earlier session, clear the site's data first: icon left of the address bar → **Site settings** → **Delete data**. This removes the previous participant's setup, documents and answers, and any downloaded model. Don't use a guest or private window instead: there the browser saves nothing, so documents, answers and interrupted questions don't survive a reload, and the page says so.
- The app itself needs only Chrome or Edge (the preview site). For the local-server path, llama.cpp setup is part of the test; Node.js and git are needed only to run the app locally.
- Don't install anything else for them.
- For the local-server path, they follow the [user guide](user-guide.md) from its [quick start](user-guide.md#1-quick-start), which links to the full llama.cpp setup. Hand them the guide, not instructions of your own.
- On the preview site, the first **Connect** to a local server needs the browser's **Apps on device** permission. Watch whether the participant notices the prompt and understands the app's message if it was blocked; record it as a finding either way.

**Say at the start:** "We're testing the app, not you. Please think aloud: say what you're looking for and what you expect. I'll mostly stay quiet; if you're stuck, tell me, and I'll note where."

**Help rule:** if the participant asks for help or is stuck for 3 minutes, give the smallest hint that unblocks them and record it. A task completed after a hint counts as *with help*.

**Watch for, without prompting** (record each on the results sheet):
- **Back and reload.** Does the participant use the browser's **Back** button or reload the page, and does what happens match what they expected? Each screen has its own address, so Back moves between setup steps.
- **Slow-model advice.** If the model test reports a slow speed, it suggests closing programs or a lighter model. Do they read it, and act on it?
- **Interrupted question.** If they reload or close the page during a question, the page offers **Continue**. Do they understand it?
- **Help.** Do they open **Help** (the user guide)? When, and did it answer what they were looking for?
- **Storage and backup**, at the bottom of the research screen. Do they open it? It isn't part of any task, so not opening it is expected; note it if they look for it.

**Optional add-on:** if the participant works in a research group and agrees, follow the session with the 15-minute [Circles interview](circles-interviews.md). It is a separate conversation with its own results sheet; ask it after the questions below, so it doesn't colour the usability results.

### Tasks

Start the timer at task 1 and stop it when the first answer appears in task 4.

1. "Open Kovrune and get it ready to use." Give them the preview link, <https://kovrune.pages.dev/>, and the [user guide](user-guide.md). Running it locally with `npm run dev` is only needed if the preview cannot reach their local server.
2. "Set Kovrune up so that it can answer questions." This covers the device step, the model (the local server or the browser download) and the model test. A browser download of 1–2.4 GB counts toward the time; note its share separately.
3. "Add your PDF."
4. "Ask the question you brought, and tell me whether you trust the answer, and why."
5. "Ask something your PDF doesn't cover." (Suggest one if needed.)
6. *(Optional, if time allows)* "Turn on Wikipedia and ask a general question about your PDF's topic."

### Questions after the tasks

1. What does the verdict on your answer (for example **Backed by quotes** or **Needs checking**) mean? Did you open **Why**?
2. How would you check whether the answer is right?
3. What was the most confusing moment?
4. Would you use this for real work? What would stop you?
5. Where do you think your documents and questions went?

Questions 1, 2 and 5 check whether the trust and privacy messages come across. A participant who reads **Backed by quotes** as "the answer is correct" is a finding even if they completed every task.

## Results sheet

Copy this for each participant.

```text
Participant:            P_  (researcher / developer)
Machine:                OS, CPU, RAM, GPU; hardware class 1/2/3
Path:                   browser / local server (llama.cpp / Ollama)
Model:                  Qwen3.5-4B / 2B
Other programs open:    (e.g. Excel, many browser tabs; they slow the model on laptops)
Model test speed:       __ tokens/s   slow-model advice shown? yes / no   acted on? ______
Build:                  commit __ (bottom of the page)

Task 1 start app:       done / with help / not done   time __   notes
Task 2 setup:           done / with help / not done   time __   (download __ min)
Task 3 add PDF:         done / with help / not done
Task 4 own question:    verdict shown ______  Why opened? yes / no   answer correct? yes / partly / no
                        trusts it? ______ why ______
Task 5 not covered:     label shown ______   correct refusal? yes / no
Task 6 Wikipedia:       done / skipped        label ______ correct? ______

Time to first answer:   __ min (from task 1 to the first answer in task 4)
Hints given:            where, and what was said
Errors seen:            messages, as shown
Back / reload:          used? where ______   did what they expected? yes / no ______
Interrupted question:   seen? yes / no   understood Continue? ______
Help opened:            when ______   found what they needed? ______
Storage and backup:     opened? yes / no   why ______
Answers to questions:   1 ______ 2 ______ 3 ______ 4 ______ 5 ______
```

## Reporting

Summarize the sessions in `m1-plan.md` under slice 4:

- **Counts:** how many of N completed setup and task 4 without help (target ≥ 3 of 5), and the time to first answer per participant (target under 15 minutes).
- **False reassurance:** of the answers labelled **Backed by quotes** (the precise label **Quotes found**) in tasks 4–6, how many the participant or moderator judged wrong or only partly right (the "answer correct?" line of the results sheet). Report it as "N of M" across all sessions; the target is under 10% ([`design.md` §1.6](design.md#16-success-metrics)). Note which of them the participant trusted.
- **Findings:** where people got stuck, which messages were misread, and how answer quality compared with each participant's own judgement.
- **Navigation and help:** how many used Back or reload, and how many of those got what they expected; how many opened Help, and whether it helped; whether anyone saw the slow-model advice or the "Interrupted question" notice, and what they did. These are the first sessions with these features, so even one confusion is worth an issue.
- **Build:** the commit every session ran; if they differ, say which sessions ran which.

Each finding should be specific enough to fix, for example "P2 thought the Test model step had frozen during the 40-second check". Open an issue for each one that needs a code or docs change.

Before writing anything up, ask participants for permission to quote them, and don't record their documents or their machines' details beyond what is listed above.
