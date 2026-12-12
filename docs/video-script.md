# Ariadne submission video

Start `npm run demo` and open the address it prints in a landscape browser window, or open the published GitHub Pages link. Wait for **Works offline**. Read only the quoted narration. The timeline runs for 1 minute 48 seconds and follows the same seven beats as a strong Relate demo: problem, path, rehearsal with rollback, next steps, plain English, benchmark, reproduce.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:19 | **Home**. Point to the question and the four cards. | “Can this patient join the trial? Today someone reads every trial’s rules against the notes by hand. Keyword search cannot tell ‘had a heart attack’ from ‘denies diabetes’. Ariadne checks a note against 500 real trials in one Relate graph.” |
| 0:19–0:32 | Click **Try a sample patient**, then **Find trials**. Point to the tab counts. Click **Ruled out**, open the first trial, then **See the proof**. | “Every verdict is a path. The note says myocardial infarction; MeSH in the graph walks it to heart diseases and cardiovascular diseases, which is the trial’s exclusion.” |
| 0:32–0:55 | Back to **Summary**. Click **Does not** on the heart attack. Point to the line that says the trial moves from **Ruled out** to **Needs checking** and how many trials change. | “Rehearse a change. If the heart attack were not in the note, this trial moves from ruled out to needs checking, and every other trial that depended on it changes too. Relate stages the change in a transaction and rolls it back. Nothing is saved.” |
| 0:55–1:09 | Click **2 · Trials**. Point to **Closest to eligible** and **Ask about these next**. Click a “1 question away” card. | “Most trials need more information, and Ariadne will not guess. It shows which trials are one question away, and which missing facts keep the most trials open, so the coordinator knows what to ask next.” |
| 1:09–1:21 | Click **Ask Ariadne**, open **Turn on AI answers**, pick a provider, paste a key, type “Why is this trial ruled out?” and press **Ask**. | “Ask in plain English. With your own key, any of several AI providers answers from the graph’s results. It is never sent the note, and it never changes a verdict.” |
| 1:21–1:33 | Click **Evidence**. | “On NIST’s 2021 clinical trials benchmark, the graph ranking beats keyword search on point estimates; the significance tests do not clear, and we show that.” |
| 1:33–1:48 | Show a terminal with `npm ci` and `npm run judge`, then return to the app. | “Reproduce it offline: npm ci, then npm run judge checks the committed Relate store and the sample answers. Built with Claude, Codex and DeepSeek. Ariadne explains trial rules. It is not medical advice.” |

The typed-question feature uses a model key supplied by the viewer. Say which provider the recording used in the video description.

Use the narration column as captions, preserving the time ranges.
