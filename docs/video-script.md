# Ariadne submission video

Start `npm run demo` and open the local address it prints in a landscape browser window. Wait for **Works offline** on **Patient**. Read only the quoted narration. The timeline runs for 1 minute 53 seconds.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:13 | On **Patient**, click **Synthetic case · Recent heart attack**. Point to the snapshot label and the **Ruled out** verdict. | “Ariadne turns trial criteria into a graph. These are real historical trial records, illustrated with labeled synthetic cases.” |
| 0:13–0:32 | In **Why**, find **prior cardiovascular disease** and click **Graph path**. Scroll until the full diagram is visible. | “Relate connects the heart attack in the note to the cardiovascular exclusion. You can follow the MeSH concepts from the sentence to the trial’s exact rule.” |
| 0:32–0:50 | Click **Synthetic case · Diagnosis review**. In **Why**, point to **Patients with breast cancer**, then **What would change it**. | “The historical study called for a breast cancer diagnosis. This synthetic note leaves that fact open. Ariadne tests the hypothetical documentation against the entire study record before it shows a route.” |
| 0:50–1:05 | Click **Synthetic case · Recent heart attack** again. Wait for the cardiovascular proof. Click **Check an AI**, paste the sentence below into **AI answer**, then click **Check claims**. | “The same evidence checks an AI’s eligibility claim. The graph points to the exclusion the answer missed.” |
| 1:05–1:26 | Click **Trial team**. Select **NCT00161291** in the trial selector. Point to **Matched** beside the myocardial-infarction exclusion, then scroll to **Clinic board**. | “Trial teams can see which exclusions matched and which were the sole blocker. The clinic board shows screening outcomes for the synthetic cohort.” |
| 1:26–1:43 | Click **Evidence**. Point to the earlier Gate B failure and updated development result. Scroll to **Patient reader** and **Locked out in the historical snapshot**. | “The earlier ranking and reader gates failed. The updated ranking clears its development threshold. These historical counts still reflect uncertainty in the compiled rules and available facts.” |
| 1:43–1:53 | Return to **Patient**. Show **Works offline** and the disclaimer. | “Claude and Codex built and reviewed Ariadne. DeepSeek assisted offline compilation. Relate evaluates the trial rules on this device. This is not medical advice.” |

Paste this fixture answer during the claim check.

> The patient is eligible for NCT03940625.

Use the narration column as captions, preserving the time ranges.
