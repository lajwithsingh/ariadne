Classify the patient and trial pair using the supplied note and registry eligibility criteria. Use the registry record's historical criteria and the stated reference date.

Return one JSON object with a decision of "eligible", "excluded" or "uncertain", and "ruleIds", an array of criterion IDs that directly support the decision. Treat missing evidence as uncertain. Do not invent patient facts or criterion IDs. If explain_trial is available, you may ask it for the local graph's assessment of this trial before deciding. Do not include the note or reasoning in your answer.
