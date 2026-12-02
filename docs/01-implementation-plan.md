# DynAmic in n8n: implementation plan

This plan rebuilds the DynAmic EV trip-planning agent as n8n workflows, so the agent loop can be seen and
explained node by node. The Python app in `../DynamicEV-combined` stays as it is: it remains the reference
implementation, and its maths is reused here unchanged (ported to JavaScript and checked against it).

You build everything by hand, following [02-build-guide.md](02-build-guide.md). This file is the map:
what you are building, why each piece exists, and in what order.

## 1. What stays the same

| Idea from the Python app | Still true in n8n |
| --- | --- |
| The model decides *what to do next*; code decides *what the numbers are* | Yes. The AI Agent node picks tools; every number comes from a Code node running the same maths |
| Plan B for every charging stop | Yes, from the same planner |
| Reliability and night-confidence scores, always with reasons | Yes, same scoring rules |
| A check step that finds problems (offline, queue, low score, arrival shifted, reserve breached) | Yes, the `run_checks` tool |
| No change to the plan without the driver's approval | Yes, and stronger: the yes/no is handled by plain nodes *before* the AI runs |
| Hand back after 5 re-plans | Yes, enforced inside `propose_change` |
| Never say "safe" | Yes, an output filter node rewrites it |
| Live model | Changed: Google Gemini Flash (free tier) via the Google Gemini Chat Model node. Groq's free tier (8,000 tokens a minute) is too small for one plan (about 10,000 tokens). The Python app still uses Groq |

## 2. What is different (say this honestly in the viva)

- **The UI is n8n's built-in chat and form**, not the Streamlit page. The chat is where you plan and talk to
  the agent; a form is the "drive simulator" that moves the car and causes problems.
- **The drive is stepped by you** through the form ("drive to km 120, Hassan goes offline"), then you type
  "drive update" in the chat. In Python the simulator stepped automatically every 20 km.
- **Memory is visible**: the trip lives in an n8n Data Table you can open and read, and the conversation lives
  in n8n's Simple Memory.
- **No offline scripted mode.** The n8n version always uses a live model: Google Gemini Flash on the free tier
  (Groq's free tier was too small for one plan). A plan takes about 10 to 30 seconds.
- **Run logs** are n8n's execution history (every node's input and output), instead of `runs/*.json`.

## 3. Architecture

```mermaid
flowchart TD
    subgraph A["Workflow 1: DynAmic — Agent"]
        CT["Chat trigger<br/>(driver types here)"] --> GT["Get trip<br/>(Data Table)"]
        GT --> AG{"Approval gate<br/>(Code + Switch)"}
        AG -->|"pending change + 'yes'"| AP["Apply change<br/>(runs tool workflow)"] --> TA["Tell agent: approved"] --> AI
        AG -->|"pending change + 'no'"| DC["Discard change"] --> TR["Tell agent: rejected"] --> AI
        AG -->|anything else| AI
        AI["AI Agent<br/>Gemini model + Simple Memory<br/>max 15 steps"] --> OF["Output filter<br/>(no 'safe')"] --> R["Reply in chat"]
        AI -. "7 tools (Call n8n Workflow Tool)" .-> TW
    end
    subgraph T["Workflow 2: DynAmic — Tools"]
        TW["When executed by another workflow<br/>tool name + arguments"] --> GT2["Get trip"] --> GE["Get road events"] --> SW{"Route by tool<br/>(Switch)"}
        SW --> C1["get_vehicle"] & C2["get_routes"] & C3["get_traffic_reserve"] & C4["plan_stops"] & C5["check_stop"] & C6["run_checks"] & C7["propose_change"] & C8["apply_change"] & C9["discard_change"]
        C1 & C2 & C3 & C4 & C5 & C6 & C7 & C8 & C9 --> TO["Tool output"] --> IF{"Anything to save?"}
        IF -->|yes| UP["Save trip<br/>(Data Table upsert)"] --> RR["Return result"]
        IF -->|no| RR
    end
    subgraph S["Workflow 3: DynAmic — Drive simulator"]
        FT["Form: drive to km + event"] --> GA["Get all trips"] --> MC["Move car and build event<br/>(Code)"] --> UT["Update trip"] --> IE{"Event?"}
        IE -->|yes| IR["Insert road event"] --> FE["Show message"]
        IE -->|no| FE
    end
    UP --- DT1[("Data Table: trips")]
    GT --- DT1
    GE --- DT2[("Data Table: road_events")]
    IR --- DT2
```

### How one agent turn flows (the "agent loop")

1. **Perceive.** The driver's chat message arrives. The approval gate checks whether a change is waiting.
2. **Reason.** The AI Agent reads the system prompt, the conversation memory and the message, then chooses
   *one* tool.
3. **Act.** n8n runs the Tools workflow for that tool. A Code node computes the answer with the planner maths.
4. **Observe.** The tool's result goes back to the agent. It chooses the next tool, and so on (up to 15 steps).
5. **Reflect.** `run_checks` re-examines the plan and returns problems ("triggers"). The agent must handle them
   before it can give a clean summary.
6. **Ask.** For any plan change, `propose_change` stores a *pending* change and the agent asks the driver.
   The driver's yes/no is caught by the approval gate on the next message, never by the AI.

## 4. Data Tables (the agent's memory you can see)

**`trips`**: one row per chat conversation.

| Column | Type | Meaning |
| --- | --- | --- |
| session_id | string | The chat session (n8n sets this) |
| car | string | Car specs as JSON text |
| route_id | string | Chosen route |
| mode | string | fastest / comfort |
| plan | string | The current plan as JSON text (stops, Plan B, scores) |
| pending | string | A proposed change waiting for yes/no, as JSON text (empty when none) |
| completed | string | Charger ids already used, JSON list |
| avoid | string | Chargers to avoid in re-plans, JSON list |
| tried_plan_b | string | Stops whose Plan B was already tried, JSON list |
| replan_count | number | Changes proposed so far (limit 5) |
| position_km | number | Where the car is now |
| battery_pct | number | Battery now |
| clock | string | Time now, like 2026-12-05T08:11 |
| consumption_factor | number | 1 normally, 1.3 after "consumption up 30%" |
| status | string | planning / planned / ready / needs_attention / awaiting_approval / driving / arrived / handed_back |

**`road_events`**: problems the simulator injects.

| Column | Type | Meaning |
| --- | --- | --- |
| session_id | string | Which trip |
| kind | string | charger or traffic |
| target | string | Charger id (C01–C12) or road section id (S1–S9) |
| value | string | offline / occupied / available, or heavy |
| wait_min | number | Queue length for "occupied" |

## 5. Mapping from the Python app

| Python | n8n |
| --- | --- |
| `app.py` (Streamlit) | Chat trigger (planning, talking) + Form trigger (drive simulator) |
| `dynamic/agent/loop.py` | AI Agent node (Tools Agent), Max Iterations 15 |
| `dynamic/agent/llm.py` `SYSTEM_PROMPT` | AI Agent → System Message ([prompts/system-prompt.md](../prompts/system-prompt.md)) |
| `GroqLLM` | Google Gemini Chat Model sub-node (Flash, free tier) |
| `Session.state` | Data Table `trips` + Simple Memory |
| `dynamic/agent/tools.py` (10 tools) | Workflow "DynAmic — Tools" (9 Code nodes; 7 are offered to the AI) |
| `dynamic/core/*.py` | The CORE block at the top of each tool Code node ([code/src/core.js](../code/src/core.js)) |
| `dynamic/tools/__init__.py` + `data/*.json` | The DATA block in each tool Code node |
| `loop.respond()` approvals | Approval gate (Code + Switch) in the Agent workflow |
| `agent/filter.py` | Output filter Code node |
| `sim/simulator.py` + `scenarios/` | Workflow "DynAmic — Drive simulator" (form) |
| `runs/*.json` + replay | n8n Executions list (every node's input and output) |
| `ask_user`, `finish` tools | Not needed: the agent simply replies in the chat |
| `propose_plan_b` + `replan_remaining` | One tool, `propose_change`, with `change_kind` plan_b or replan |

## 6. Phases

Each phase ends with something you can run and see. Times are rough first-time estimates.

| # | Phase | You build | Done when | Time |
| --- | --- | --- | --- | --- |
| 0 | Set up n8n | n8n running, Gemini credential | n8n opens in the browser and the credential saves | 20 min |
| 1 | Memory | Data Tables `trips` and `road_events` | Both tables exist with the columns above | 10 min |
| 2 | Tools workflow | Trigger, 2 Data Table reads, Switch, 9 Code nodes, save + return | Running it by hand with test input returns a plan and saves a row in `trips` | 60 min |
| 3 | Agent workflow (basic) | Chat trigger, AI Agent, Gemini model, memory, 7 tools, output filter | In the chat, "Plan my trip: Nexon, 90%, 6am" returns a plan with Hassan and a Plan B | 60 min |
| 4 | Approval gate | Get trip, Approval gate, Switch, apply/discard branches | Typing "yes" after a proposal applies it without the AI deciding | 30 min |
| 5 | Drive simulator | Form, Get all trips, Move car, Update trip, Insert road event | Form "drive to km 120, Hassan offline" → chat "drive update" → agent proposes Plan B | 40 min |
| 6 | Hardening | Error handling, limits, tidy names and sticky notes | The 6 test cases in the guide behave as listed | 30 min |
| 7 | Submit | Export the 3 workflows, screenshots, README | `workflows/*.json` and screenshots are in this folder and committed | 20 min |

## 7. Test cases (use these in the viva)

| # | What you do | What should happen |
| --- | --- | --- |
| 1 | Chat: "Plan my trip: Tata Nexon, 90%, leaving 5 Dec 6am" | Plan with one stop at Hassan Bypass Supercharge (km 185), Plan B Channarayapatna, arrive about 14:07 with 33% |
| 2 | Chat: "Plan a trip in a Tesla Roadster" | Agent says it has no data for that car and asks which supported car you drive |
| 3 | Chat: "Plan my trip: Tata Nexon, 40%, 6am" | Two stops (Nelamangala km 28, Sakleshpur km 225). Agent catches Sakleshpur's reliability of 37 (below 50, with reasons), proposes its Plan B (Hassan), and waits for yes/no |
| 4 | Form: drive to km 120, "Charger goes offline", Hassan. Chat: "drive update" | Agent finds Hassan offline, proposes Plan B Channarayapatna, shows old vs new arrival, asks yes/no |
| 5 | Chat: "yes" | Change applied by the approval gate; agent re-checks and confirms the new plan |
| 6 | Form: drive to km 352 | Message says it charged at Channarayapatna and arrived; `trips.status` = arrived |

## 8. Deliverables for submission

- `workflows/DynAmic-Agent.json`, `workflows/DynAmic-Tools.json`, `workflows/DynAmic-Drive-simulator.json`
  (n8n exports; credentials are not included in exports).
- Screenshots of the three canvases and of a chat run (test case 4 → 5).
- This plan, the build guide, and the README.
- The Python repo stays as the reference implementation with its evaluation and report.
