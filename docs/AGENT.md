# Paired 2021 development agent comparison

Both arms receive the same registered public TREC 2021 development note, historical criteria, reference date and prompt. They use the same provider, pinned model, zero temperature and output cap. One arm can request a local Ariadne `explain_trial` call. Both arms use the same final JSON contract, including when the tool-enabled arm answers without a call. The report counts correct decisions, judged exclusions called eligible, uncertain or malformed answers, and invalid criterion citations. [Registration](../config/agent-2021.json) · [Prompt](../prompts/agent-2021.md)

## Choose and register an endpoint

The committed registration is `openai-compatible` with the pinned model `deepseek/deepseek-v4.1-flash-1017`, reached through OpenRouter (`https://openrouter.ai/api/v1`). The clean replay in `tools/check-results.mjs` supplies that base URL and a price ceiling of 0.002 USD per attempt for its dry runs. A live run must use the same provider and model as the config.

Set `provider` and `model` in [config/agent-2021.json](../config/agent-2021.json) and commit that choice before a live run. Leave the sampling fields and data fingerprints intact. The provider and exact model must match your shell settings. Use a dated model version or an immutable provider deployment. A `latest` or automatic routing alias is refused. If an OpenAI-compatible provider documents a different exact response ID or suffix for that same pinned model, set `ARIADNE_AGENT_RESPONSE_MODEL_ALIASES` to the comma-separated response IDs before the dry run. Use those same values for the live run. The list contributes to the registration hash. Results from different providers are separate runs and are unsuitable for direct comparison.

| Provider | Set in the owner’s terminal |
| --- | --- |
| `openai-compatible` | `ARIADNE_AGENT_PROVIDER=openai-compatible`, `ARIADNE_LLM_MODEL`, `ARIADNE_LLM_BASE_URL`, and `ARIADNE_LLM_API_KEY` for the live run. Use the API root, such as `https://api.openai.com/v1` or `https://openrouter.ai/api/v1`. |
| `anthropic` | `ARIADNE_AGENT_PROVIDER=anthropic`, `ARIADNE_LLM_MODEL`, and `ANTHROPIC_API_KEY` for the live run. The Messages API host is `api.anthropic.com`. |
| `ollama` | `ARIADNE_AGENT_PROVIDER=ollama` and the pinned `ARIADNE_LLM_MODEL` tag. Start the server at `127.0.0.1:11434` with `OLLAMA_NO_CLOUD=1`. The earlier registered tag was `qwen3:8b`. To use it, register it in the config first. Matching the tag does not authenticate the installed weights. |

Codex and Claude Code are interactive coding products. To benchmark an underlying model, use its provider API key and an API model that supports the required chat and tool operations. An OpenAI-compatible endpoint must support Chat Completions, zero temperature, tools and JSON object output. OpenAI’s hosted endpoint uses `max_completion_tokens`. Other compatible endpoints use `max_tokens`. The Anthropic adapter uses prompt-driven JSON with the same local validation in both arms. It does not activate a provider JSON mode. The tool follow-up retains the tool definition and disables further tool calls. Reports count token-limit truncation separately from malformed output. Temperature zero fixes the sampling setting. Hosted answers can still vary across repetitions. [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat) · [OpenRouter Chat Completions](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) · [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create)

## Plan before enabling remote access

Remote runs are restricted to the registered public 2021 development sample. The benchmark adapters also accept the pinned bundled synthetic fixture for testing. Do not use real patient notes or pasted notes with a hosted model. The live CLI requires `--allow-remote` and prints the endpoint host before its first request. Redirects are disabled. Reports retain public identifiers, registration metadata, decisions and token counts. They exclude note, prompt and response text and credentials.

Set `ARIADNE_AGENT_MAX_REQUEST_USD` for a remote dry run. Use a conservative upper bound from the chosen provider’s pricing for one accepted request. Include the full billable input window, the registered output cap, cached or reasoning tokens if billed, and any per-request charge. The offline estimate multiplies that ceiling by every possible attempt, including retries. For a live run, also set `ARIADNE_MAX_USD` to the total project ceiling. The compiler and benchmarks share the same local usage journal. Each attempt reserves its maximum first. Anthropic spend is accounted for at the per-attempt ceiling. The same rule applies to any endpoint that omits billed cost. An incomplete run produces no comparative scores.

From the repository root, with Node 22 and the pinned 2021 data installed, preview the provider and estimate. The dry run needs neither an API key nor a network connection.

```powershell
npm.cmd run agent -- --dry-run
```

Use the fixture mock to check the harness locally without a model.

```powershell
npm.cmd run agent -- --mock
```

After committing the selected provider and model, use the same endpoint and price ceiling as the dry run. Set the key and project cap in your private terminal. For a hosted endpoint, run:

```powershell
npm.cmd run agent -- --live --allow-remote
```

For the registered loopback Ollama endpoint, use `npm.cmd run agent -- --live`. A completed run writes `results/agent-2021-<registrationHash>.json`. Earlier registrations keep their own files. [Generated dry run](../results/agent-dry-run-2021.json) · [Synthetic mock](../results/agent-mock.json)
