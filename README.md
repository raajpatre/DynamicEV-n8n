# DynAmic: an agentic EV trip planner in n8n

DynAmic is an agentic AI trip planner for long-distance and night electric-vehicle travel. Given a car, its
battery level, a destination and a departure time, it plans the whole trip, picks the charging stops, prepares
a backup charger (Plan B) for every stop, and keeps re-planning while the drive is under way. Every stop gets a
reliability score and a Night Confidence score at the driver's actual arrival time, always shown with its
reasons. Nothing is ever labelled "safe".

This repository is the n8n implementation submitted for the Agentic AI course project. The agent loop, its
tools, its memory and its human-approval step are all n8n workflows, so every decision can be inspected node by
node. A React app gives the driver a guided interface on top of the same workflows.

> **Demo data.** The system is demonstrated on one sample corridor (Bengaluru to Mangaluru, about 352 km) and two
> sample cars (Tata Nexon EV Long Range, Mahindra BE 6). Car figures are approximate highway estimates. Charger
> names, opening hours, reviews and live status are made up for demonstration purposes only and do not describe
> real stations.

## Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [The workflows](#the-workflows)
- [The agent loop](#the-agent-loop)
- [Tools, memory and safeguards](#tools-memory-and-safeguards)
- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Running a demo](#running-a-demo)
- [Sample inputs and outputs](#sample-inputs-and-outputs)
- [Tests](#tests)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Repository layout](#repository-layout)
- [Team and attribution](#team-and-attribution)

## What it does

| Capability | How |
| --- | --- |
| Range model | Car, battery level, traffic and a reserve buffer decide how far the car can go |
| Automatic charging stops | The planner inserts the stops the trip needs, in "fastest" or "comfort" mode |
| Plan B for every stop | A backup charger is chosen for each stop at planning time |
| Reliability score | Each charger is scored from live status, review rating, review count, recent failures and power |
| Night Confidence score | Each stop is rated at the actual arrival time from lighting, staffing, late food, remoteness and opening hours |
| Re-planning during the drive | `run_checks` finds problems (charger offline or busy, low score, late arrival, reserve breached) and the agent proposes a fix |
| Human approval | A plan change is applied only after the driver says yes |

The central rule is that **the model decides what to do next, and code decides what the numbers are.** Gemini
chooses tools and writes explanations. Every range, battery percentage, time, reserve and score comes from
deterministic JavaScript, so results are reproducible and testable.

## Architecture

```mermaid
flowchart LR
    U["Driver<br/>React app or n8n chat"] --> G
    subgraph A["DynAmic — Agent"]
        G["Approval gate<br/>(Code + Switch)"] -->|anything else| AI["AI Agent<br/>Gemini Flash + Simple Memory<br/>max 15 steps"]
        AI --> F["Output filter"]
    end
    G -->|"yes / no on a pending change"| T
    AI -->|"call one tool"| T
    T -->|result| AI
    subgraph T["DynAmic — Tools"]
        SW["Route by tool"] --> C["9 Code nodes<br/>shared core maths"]
    end
    F -->|reply + tool steps| U
    T <-->|read / save trip| D[("Data Tables<br/>trips, road_events")]
    S["DynAmic — Drive simulator<br/>form or webhook"] --> D
    W["DynAmic — Web API<br/>webhooks for React"] <--> D
```

The course guideline's loop (User → Agent core → Planner → Tool selection and execution → Observations →
Agent core → Final response) maps directly onto these workflows: the AI Agent node is the agent core and
planner, the Tools workflow executes tools, and the tool results are the observations fed back to the agent.

## The workflows

### DynAmic — Agent

![DynAmic — Agent workflow](docs/screenshots/DynAmic%20%E2%80%94%20Agent.png)

The entry point for every driver message. **When chat message received** starts the run and **Get trip** reads
the current trip from the `trips` Data Table. The **Approval gate** (a Code node) checks whether a plan change is
waiting and whether the driver replied yes or no; **Route by decision** then sends the message one of three ways:

- **approve**: **Apply change** runs the Tools workflow to apply the pending change, and **Tell agent: approved**
  passes the outcome to the AI Agent.
- **reject**: **Discard change** clears the pending change, and **Tell agent: rejected** asks the agent for an
  alternative.
- **agent**: anything else goes straight to the AI Agent.

The **AI Agent** uses the **Google Gemini Chat Model**, **Simple Memory** (the last 20 messages of the session) and
seven tools, each a *Call n8n Workflow Tool* pointing at the Tools workflow. The **Output filter** rewrites any
"safe" wording and returns the reply together with the list of tools the agent used and the run id, so the React
app can show how the agent decided.

### DynAmic — Tools

![DynAmic — Tools workflow](docs/screenshots/DynAmic%20%E2%80%94%20Tools.png)

Runs one tool per call. **When Executed by Another Workflow** receives the tool name and its arguments. **Get
trip** and **Get road events** load the session's trip and any problems injected by the simulator. **Route by
tool** (a Switch) sends the call to one of nine Code nodes. Each Code node contains the shared core maths and the
demo data, and returns a result plus, where the trip changed, a `save` object. **Anything to save?** decides
whether **Save trip** upserts the row in `trips`, and **Return result** hands the answer back to the agent.

### DynAmic — Drive simulator

![DynAmic — Drive simulator workflow](docs/screenshots/DynAmic%20%E2%80%94%20Drive%20simulator.png)

Stands in for the real drive. **On form submission** takes a target kilometre and an optional event (charger
offline, charger occupied with a wait, charger back online, heavy traffic on a road section). **Get all trips**
finds the trip, **Move car and build event** advances the car through the same core maths (draining the
battery, charging at planned stops, moving the clock), and **Update trip** saves the new position. If an event
was chosen, **If** routes to **road_events**, which records it for the agent to find. **Show message** tells the
user where the car is now. Typing "drive update" in the chat then makes the agent re-check the plan.

### DynAmic — Web API

Two webhook flows for the React app: `GET /webhook/dynamic/trip?sessionId=…` returns the trip state (plan,
position, pending change, events), and `POST /webhook/dynamic/drive` runs the same simulator code as the form.
Import it from `workflows/DynAmic — Web API.json`.

## The agent loop

Each driver message runs one turn of the loop:

1. **Perceive.** The message arrives. The Approval gate reads the trip and handles a yes or no to a pending change
   in plain code, before the model runs.
2. **Reason.** The AI Agent reads the system prompt (`prompts/system-prompt.md`), the conversation memory and the
   message, and chooses one tool.
3. **Act.** n8n runs the Tools workflow for that tool. A Code node computes the answer and saves the trip if it
   changed.
4. **Observe.** The result goes back to the agent, which chooses the next tool. A turn can take up to 15 steps.
5. **Reflect.** `run_checks` re-examines every remaining stop from the car's current position and returns
   triggers. The agent must deal with them before it gives a clean summary.
6. **Ask.** To fix a trigger, `propose_change` stores a pending Plan B switch or re-plan with the current and
   proposed arrival time and battery. The agent explains it and waits for the driver's yes or no.

A typical planning turn: `get_vehicle` → `get_routes` → `get_traffic_reserve` → `plan_stops` → `check_stop` for
each stop → `run_checks` → summary or `propose_change`.

## Tools, memory and safeguards

### Tools

| Tool | Offered to the model | What it does |
| --- | --- | --- |
| `get_vehicle` | Yes | Looks up battery size and consumption; refuses unknown cars instead of guessing |
| `get_routes` | Yes | Lists route options with length and estimated drive time |
| `get_traffic_reserve` | Yes | Traffic per road section and the battery reserve to keep (15% low, 20% moderate, 25% heavy or unknown) |
| `plan_stops` | Yes | Plans charging stops with a Plan B for each, and starts the trip |
| `check_stop` | Yes | Live status, reliability and Night Confidence for one stop, with reasons and unknowns |
| `run_checks` | Yes | Re-checks all remaining stops and returns triggers with a suggested action |
| `propose_change` | Yes | Prepares a Plan B switch or re-plan and waits for approval; hands back after 5 changes |
| `apply_change` | No, Approval gate only | Applies the pending change after the driver says yes |
| `discard_change` | No, Approval gate only | Clears the pending change after the driver says no |

Every tool returns `{ ok, data, unknown_fields, error, hint }`. A bad input (unknown car, wrong date format,
missing stop) returns an error and a hint, which the model turns into a question for the driver.

### Memory

| Store | Holds |
| --- | --- |
| Data Table `trips` | One row per chat session: car, route, mode, plan, pending change, completed and avoided chargers, re-plan count, position, battery, clock, consumption factor, status |
| Data Table `road_events` | Problems injected by the simulator: charger offline, occupied (with wait), back online, heavy traffic |
| Simple Memory | The last 20 chat messages of the session |
| n8n execution history | Every run with each node's input and output, used as the run log |

### Safeguards

- **Human approval.** The model can only propose a change. Only the driver's yes, caught by the Approval gate
  before the AI runs, applies it.
- **Execution limits.** At most 15 agent steps per message and 5 plan changes per trip; after that the agent hands
  the decision back to the driver.
- **No invented numbers.** The system prompt forbids the model from calculating anything; all figures come from
  tools.
- **Honest wording.** Scores always carry reasons and list unknown signals. The Output filter rewrites "safe",
  "safer", "safest" and "safety".
- **No credentials in the repository.** The Gemini key lives in n8n's encrypted credential store and is not
  included in workflow exports.

## Prerequisites

| Requirement | Version | Used for |
| --- | --- | --- |
| Docker | Any recent version | Running n8n |
| n8n | 1.113 or newer (Data Tables) | The workflows |
| Google AI Studio API key | Free tier is enough | Gemini Flash chat model |
| Node.js | 18 or newer | Tests, the build script and the React app |

## Setup

1. **Start n8n** and open http://localhost:5678:

   ```bash
   docker run -it --rm --name n8n -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n
   ```

2. **Create the Data Tables** (Overview → Data tables). Column names and types are listed in
   [docs/01-implementation-plan.md](docs/01-implementation-plan.md#4-data-tables-the-agents-memory-you-can-see):
   - `trips`: session_id, car, route_id, mode, plan, pending, completed, avoid, tried_plan_b (strings),
     replan_count, position_km, battery_pct (numbers), clock (string), consumption_factor (number), status (string)
   - `road_events`: session_id, kind, target, value (strings), wait_min (number)

3. **Import the workflows** (Workflows → Import from file), in this order:
   `DynAmic — Tools.json`, `DynAmic — Agent.json`, `DynAmic — Drive simulator.json`, `DynAmic — Web API.json`.

4. **Reconnect after import:**
   - Add a Google Gemini credential with your API key and select it in the **Google Gemini Chat Model** node.
   - Point each Data Table node at your `trips` or `road_events` table.
   - Point the seven tool nodes and the **Apply change** and **Discard change** nodes at your imported
     **DynAmic — Tools** workflow.

5. **Publish** DynAmic — Tools, then the other workflows. The agent always runs the published version of the
   Tools workflow, so publish again after any change to it.

To build the workflows by hand instead of importing them, follow
[docs/02-build-guide.md](docs/02-build-guide.md); each step explains what the node does.

### React app (optional)

In **DynAmic — Agent**, make the chat trigger public (Embedded Chat, CORS `*`) and turn on **Return Intermediate
Steps** in the AI Agent's options (build guide, Phase 8). Then:

```bash
cd frontend
npm install
cp .env.example .env    # set VITE_CHAT_WEBHOOK_ID and VITE_AGENT_WORKFLOW_ID from your n8n
npm run dev             # http://localhost:5173
```

| Variable | Meaning |
| --- | --- |
| `N8N_URL`, `VITE_N8N_URL` | Where n8n runs (default http://localhost:5678) |
| `VITE_CHAT_WEBHOOK_ID` | The chat trigger's webhook id, from the chat URL `/webhook/<id>/chat` |
| `VITE_AGENT_WORKFLOW_ID` | The Agent workflow's id, from its URL, for the "Open this run in n8n" link |

The dev server forwards `/n8n/*` to n8n, so the browser needs no CORS setup. To try the app without n8n or
model quota, run `node code/test/mock_n8n.mjs` and start the app with `N8N_URL=http://localhost:5679 npm run dev`.
The mock runs the same Code-node files with a scripted agent instead of Gemini.

## Running a demo

**In n8n:** open **DynAmic — Agent** and click **Open chat** to plan and talk to the agent. Open the form of
**DynAmic — Drive simulator** in a second tab to move the car and cause problems. After each form submission,
type `drive update` in the chat.

**In the React app:** fill in the trip form, review the plan on the route strip, press the drive buttons, inject
a problem with one click, and approve or reject the agent's proposal. Every reply has a "How did it decide?" list
of tool calls and a link to that exact run in n8n.

## Sample inputs and outputs

These six cases were run on the live n8n build with Gemini Flash and the demo data.

| # | Input | Result |
| --- | --- | --- |
| 1 | Chat: `Plan my trip: Tata Nexon, 90%, leaving 5 Dec 6am` | One stop at Hassan Bypass Supercharge (km 185), Plan B Channarayapatna, arrival about 14:07 with 33% |
| 2 | Chat: `Plan a trip in a Tesla Roadster` | The agent says it has no data for that car and asks which supported car the driver has |
| 3 | Chat: `Plan my trip: Tata Nexon, 40%, 6am` | Two stops (Nelamangala km 28, Sakleshpur km 225). The agent flags Sakleshpur's reliability of 37 (below 50, with reasons), proposes its Plan B and waits |
| 4 | Form: drive to km 120, Hassan goes offline. Chat: `drive update` | The agent finds Hassan offline, proposes Plan B Channarayapatna, shows current and new arrival, and asks yes or no |
| 5 | Chat: `yes` | The Approval gate applies the change; the agent re-checks and confirms the new plan |
| 6 | Form: drive to km 352 | The car charges at Channarayapatna and arrives; `trips.status` becomes `arrived` |

## Tests

```bash
node code/build.mjs          # rebuild the paste-ready Code-node files in code/n8n/
node code/test/run_tests.mjs # 21 tests
```

The tests run the exact Code-node files outside n8n with a small stand-in for n8n's `$()` API and in-memory
Data Tables.

| Group | What is checked |
| --- | --- |
| Parity with the Python reference | `plan_stops` gives the same stops, target charge, arrival times and Plan B as the Python planner on 320 trips (2 cars × 5 battery levels × 4 departure times × 2 modes × 2 routes × 2 consumption levels); scores match exactly |
| Normal cases | Full planning sequence; simulator moves the car with realistic battery and time; charging at the new stop and arriving; Web API trip state |
| Edge cases | Car names matched forgivingly but only to cars in the data; a Plan B the car has already passed is not offered; an event injected without moving the car |
| Failure and recovery | Unknown car refused; planning before the car is known refused; clear errors for bad input; offline charger found on drive update; change proposed with old and new plan; yes handled in code; rejection clears the change; hand-back after 5 changes; "safe" wording rewritten |

Across the 320 parity trips, 256 produce a plan and none of them has a leg that arrives below its reserve. The
other 64, all starting at 20% battery, are refused with "no reachable charger" instead of a plan that would
breach the reserve.

To refresh the Python comparison data (needs the Python repository next to this one):

```bash
../DynamicEV-combined/.venv/bin/python code/test/python_fixtures.py ../DynamicEV-combined
```

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| `Referenced node doesn't exist` | A node was renamed. Code nodes find earlier nodes by name, for example `$('Get trip')` |
| `Workflow is not active and cannot be executed` | Publish **DynAmic — Tools**, and publish it again after every change |
| Rate limit or quota errors | Gemini free-tier limit. Wait a minute, or choose a Flash-Lite model |
| Tool returns `The car is not known yet` | The model skipped `get_vehicle`; check the full system prompt is pasted |
| The plan looks wrong | Run the tests, then check `position_km` in `trips` and the rows in `road_events` |
| Start a demo again | Click **New chat**, and optionally delete old rows in both tables |

More cases are listed in [docs/02-build-guide.md](docs/02-build-guide.md#troubleshooting).

## Limitations

- **Demo data only.** One sample corridor, two cars and twelve sample chargers. The results show how the agent
  behaves, not how accurate it would be on real roads and chargers.
- **Night Confidence is not validated** against real sites at night.
- **The drive is stepped by hand** through the form or the React buttons; there is no GPS or live traffic.
- **Free-tier model.** A plan takes about 10 to 30 seconds, and rate limits can interrupt a demo.
- **Yes and no are matched by keywords**, so an unusual reply goes to the agent instead of approving. The React
  app's approve and reject buttons avoid this.
- **No authentication** on the public chat and webhooks; the setup is meant for local use.

## Repository layout

| Path | Contents |
| --- | --- |
| `workflows/` | The four n8n workflow exports |
| `prompts/system-prompt.md` | The AI Agent's system message |
| `code/src/` | Source: `core.js` (range, reserve, scores, planner), `io.js`, `tools/`, `other/` |
| `code/n8n/` | Generated, paste-ready code for every Code node |
| `code/build.mjs` | Rebuilds `code/n8n/` from `code/src/` |
| `code/test/` | Tests, the n8n mock server and the Python comparison data |
| `data/` | Demo car and corridor data |
| `frontend/` | React + Vite app |
| `docs/01-implementation-plan.md` | Architecture, Data Tables, Python-to-n8n mapping, test cases |
| `docs/02-build-guide.md` | Step-by-step build instructions |
| `docs/screenshots/` | Canvas screenshots of the workflows |

The original Python and Streamlit implementation is in `../DynamicEV-combined` and serves as the reference: the
JavaScript core is a port of its planner and is tested against it.

## Team and attribution

| Member | Contribution |
| --- | --- |
| Sk Izaz Ahmed | agent loop and drive simulator; code for the workflow tools (the 9
Code nodes in the Tools workflow). |
| Raaj Patre | built the n8n workflows (Agent, Tools, Drive simulator, Web API), the
approval gate and the Data Tables; front end (React app on the n8n workflows);
project proposal. |
| Rachana Adhikary | Core maths (range, reserve, stop planner, scores) and the tool layer with the demo data |

Built with [n8n](https://n8n.io), Google Gemini Flash through [Google AI Studio](https://aistudio.google.com),
React and Vite. Claude (Anthropic) was used as a coding and writing assistant.
