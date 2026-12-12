# Local MCP tools

Run the tools over standard input and output. In an MCP client configuration,
use the repository root as the working directory and set the command to
`node` with arguments `--import`, `tsx`, and `src/cli/mcp.ts`.
Append `--registry` to use the committed registry slice of real trials. The bundled synthetic fixture is the default.

Use only labelled synthetic examples with a hosted assistant, including the
Claude Desktop setup below. Local stdio connects Ariadne to the assistant.
The assistant may process prompts and tool arguments off-device. Use real notes
only after independently verifying that the entire client and model path runs
on-device. The server opens
an in-memory graph, rolls back each patient transaction and clears the current
patient after each call. Responses use public criterion text and structured
proofs. Raw note and claim excerpts are excluded from tool responses.

| Tool | Inputs |
| --- | --- |
| `match_trials` | `note`, optional MeSH `condition` and ISO `date` |
| `explain_trial` | `note`, `trial` as an NCT ID, optional ISO `date` |
| `rule_cost` | `trial` as an NCT ID |
| `concept_path` | `a` as the narrower MeSH name or ID, `b` as the broader name or ID |
| `check_claims` | `note`, `answer`, optional ISO `date` |

Omitting the date uses the snapshot reference date. Trial cost uses the selected
demo's synthetic cohort. Tools reject unexpected arguments. Public lookup
failures return `unknown_trial` or `unknown_concept`, and local evaluation
failures return `registry_unavailable`. Ariadne explains trial rules. It is not
medical advice.

## Scripted assistant demo

Install the locked dependencies with Node 22. In Claude Desktop, open **Settings → Developer → Edit Config**. Merge the entry below into your existing `mcpServers` object. Use your absolute Node 22 executable and checkout paths. Save and fully restart Claude Desktop. Find **ariadne** under **Connectors**. [Local MCP setup](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

```json
{
  "mcpServers": {
    "ariadne": {
      "command": "C:/PATH/TO/node.exe",
      "args": [
        "C:/PATH/TO/ariadne/node_modules/tsx/dist/cli.mjs",
        "C:/PATH/TO/ariadne/src/cli/mcp.ts"
      ]
    }
  }
}
```

Ask this question using the bundled synthetic trial. Approve the read-only call if the assistant asks.

> Use Ariadne's explain_trial tool on NCT00000001 with this synthetic note dated April 27, 2021. “A 62-year-old woman with breast cancer. She had a recent heart attack. She denies diabetes.” Which rule determines the verdict? Cite its ID and explain the MeSH path.

The scripted benchmark uses a committed API provider and pinned model with the
public 2021 development sample. An interactive Codex or Claude Code session
cannot act as that API endpoint. [Registered provider setup](AGENT.md)

## Ask a hosted model through the MCP tools

`npm run ask` connects a hosted model to the same MCP server, in the same process, and prints the model's answer. The model reads only the tools' structured results.

```powershell
$env:ARIADNE_LLM_API_KEY = "your OpenRouter key"
npm run ask -- --allow-remote "Which trials rule out the heart attack patient, and why?"
```

Run `npm run ask -- --allow-remote` with no question to get an `Ask Ariadne >` prompt and ask several questions in a row; type `exit` to stop. The key can also live in `.env` (copy `.env.example`). If the model keeps calling tools, the last round offers it no tools and asks it to answer from the results it already has.

- **Provider and model:** OpenRouter, `deepseek/deepseek-v4.1-flash-1017`. Set `ARIADNE_LLM_MODEL` or `ARIADNE_LLM_BASE_URL` to change them. A judge enters their own key as `ARIADNE_LLM_API_KEY` in the environment. Ariadne never stores or prints it.
- **No note leaves the device.** The model cannot send a note. Tools that need a patient take the id of one of the labelled synthetic sample patients, and the command substitutes that patient's text locally. Tool results carry public rule text and structured proofs, not note excerpts.
- **Bounded.** One answer makes at most six rounds of tool calls and 1,024 output tokens per call. Without `--allow-remote` the command prints what would be sent and stops.
- The web app decides with the graph alone. Its optional AI answers (Ask Ariadne, the user's own key) are separate from this command, which is an extra for agents and judges with a key.
