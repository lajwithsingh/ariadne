# Chatbot claim benchmark

The chatbot benchmark sends the registered public 2021 development pairs to the selected model and grades its recognized assertions through the local Ariadne MCP checker. Counts describe how the graph classifies recognized claims. A response with no recognized claim is counted separately. The sample and scoring stay fixed across providers.

The fixture mock exercises the same checker with a missed exclusion, a correct exclusion, an invented trial and a contradicted fact.

```powershell
npm.cmd run claims -- --mock
```

Use the same committed provider and pinned model registration, endpoint settings, private key and shared project budget as the paired agent benchmark. Plan this sample separately before running it. The dry run reads public judgments and works without a key or network. [Provider setup and cost ceiling](AGENT.md) · [Claim prompt](../prompts/claims-2021.md) · [Fixture results](../results/claims-mock.json)

```powershell
npm.cmd run claims -- --dry-run
```

```powershell
npm.cmd run claims -- --live --allow-remote
```

For loopback Ollama, omit `--allow-remote`. A completed run writes `results/claims-2021-<registrationHash>.json` with claim categories, token counts and public identifiers. Keep real patient notes in the on-device product workflow. [Generated dry run](../results/claims-dry-run-2021.json)
