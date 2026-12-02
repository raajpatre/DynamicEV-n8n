# DynAmic in n8n

The DynAmic EV trip-planning agent (Bengaluru → Mangaluru), rebuilt as n8n workflows so every step of the
agent loop is visible on a canvas. The original Python app lives next door in `../DynamicEV-combined` and is
the reference: this version uses the same planner maths, ported to JavaScript and tested against it.

## Start here

1. Read **[docs/01-implementation-plan.md](docs/01-implementation-plan.md)**: what you are building and why,
   the architecture, the Data Tables, the phases and the test cases.
2. Build it by following **[docs/02-build-guide.md](docs/02-build-guide.md)**, phase by phase. Each step says
   what to click and what is happening.

## What's in this folder

| Path | What it is |
| --- | --- |
| `docs/01-implementation-plan.md` | The plan: architecture, memory tables, Python → n8n mapping, phases, test cases |
| `docs/02-build-guide.md` | Step-by-step build instructions with explanations |
| `prompts/system-prompt.md` | The AI Agent's system message |
| `code/n8n/` | **Paste-ready** code for every Code node (generated; paste these) |
| `code/src/` | The source those files are built from: `core.js` (maths), `io.js`, `tools/`, `other/` |
| `code/build.mjs` | Rebuilds `code/n8n/` after you change `code/src/` |
| `code/test/` | Tests that run the node code outside n8n, including a check against the Python planner |
| `data/` | Mock corridor and car data (same as the Python app; chargers are invented) |
| `workflows/` | Your exported n8n workflows, plus `DynAmic — Web API.json` for the React app |
| `frontend/` | React app on top of the workflows (Phase 8 of the guide) |

## The three workflows

| Workflow | Trigger | Job |
| --- | --- | --- |
| DynAmic — Agent | Chat message | Approval gate, then the AI Agent (Gemini + memory + 7 tools), then the output filter |
| DynAmic — Tools | Called by the agent | Runs one tool: planner maths, scores, checks, proposed changes; saves the trip |
| DynAmic — Drive simulator | Form | Moves the car along the road and injects problems (charger offline, queue, traffic) |
| DynAmic — Web API | Webhooks | Gives the React app the trip state and a drive button (same code as the simulator) |

## Checking the code

Needs Node.js 18+.

```bash
node code/build.mjs
node code/test/run_tests.mjs
```

To refresh the Python comparison data (optional, needs the Python repo next door):

```bash
../DynamicEV-combined/.venv/bin/python code/test/python_fixtures.py ../DynamicEV-combined
```
