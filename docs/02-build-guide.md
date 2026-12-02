# DynAmic in n8n: step-by-step build guide

Build the three workflows by hand, in order. Every step says **what to do**, then **what is happening**,
so you can explain each node in the viva. Read [01-implementation-plan.md](01-implementation-plan.md)
first for the big picture.

> **Two rules that save hours**
> 1. **Name nodes exactly as written here.** The Code nodes find earlier nodes by name, for example
>    `$('Get trip')`, so a different name breaks them. (Workflow names can be anything; node names cannot.)
> 2. **Paste Code from `code/n8n/`**, never from `code/src/`. The `n8n` files are complete (data + maths + tool).
>    If you change anything in `code/src/`, run `node code/build.mjs` again.

n8n's menus move between versions. If a label here differs slightly from your screen, search the node panel
for the node name and look for the same option.

---

## Phase 0 · Set up n8n (20 min)

**0.1 Start n8n.** You have Docker installed, so run this in a terminal and leave it running:

```bash
docker run -it --rm --name n8n -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n
```

Open http://localhost:5678 and create the owner account (this stays on your machine).

*What is happening:* n8n is a workflow engine running in a container. The `n8n_data` volume keeps your
workflows, Data Tables and credentials when you stop and restart it. Data Tables need a recent n8n
(1.113 or newer); the image above is the latest.

**0.2 Model key.** You add the Google Gemini key in step 3.3. n8n stores keys encrypted as *credentials*;
workflows only reference them by name, so keys never appear in exported workflow files.

---

## Phase 1 · Create the memory: two Data Tables (10 min)

**1.1** Go to **Overview → Data tables → Create data table**. Name it `trips`. Add these columns:

| Column | Type |
| --- | --- |
| session_id | String |
| car | String |
| route_id | String |
| mode | String |
| plan | String |
| pending | String |
| completed | String |
| avoid | String |
| tried_plan_b | String |
| replan_count | Number |
| position_km | Number |
| battery_pct | Number |
| clock | String |
| consumption_factor | Number |
| status | String |

**1.2** Create a second table `road_events` with: `session_id` (String), `kind` (String), `target` (String),
`value` (String), `wait_min` (Number).

*What is happening:* `trips` is the agent's **working memory** for one conversation: the car, the current plan,
a change waiting for approval, where the car is now, and how many re-plans were used. Objects such as the plan
are stored as JSON text because Data Table columns are plain types. `road_events` is the "outside world":
problems the drive simulator injects (a charger going offline, a queue, heavy traffic). n8n adds `id`,
`createdAt` and `updatedAt` columns by itself.

---

## Phase 2 · Workflow "DynAmic — Tools" (60 min)

This workflow is the agent's toolbox. The AI never computes numbers; it asks this workflow, which runs the
same maths as the Python app.

```
When Executed by Another Workflow → Get trip → Get road events → Route by tool ─┬→ Tool: get_vehicle ─────┐
                                                                                 ├→ Tool: get_routes ──────┤
                                                                                 ├→ ... (9 tools) ─────────┤
                                                                                 └→ Tool: discard_change ──┤
                                                                     Tool output ←─────────────────────────┘
                                                                          ↓
                                                              Anything to save? ─yes→ Save trip → Return result
                                                                          └─────────no───────────────↗
```

**2.1** Create a new workflow and name it **DynAmic — Tools**.

**2.2 Trigger.** Add **When Executed by Another Workflow**. Set **Input data mode** to *Define using fields
below* and add these fields:

| Name | Type |
| --- | --- |
| tool | String |
| session_id | String |
| car | String |
| battery_pct | Number |
| depart_time | String |
| route_id | String |
| mode | String |
| stop_number | Number |
| change_kind | String |
| reason | String |

*What is happening:* this is the "function signature" of the toolbox. Every tool call arrives with the tool's
name, the chat session, and whichever arguments that tool needs. Unused arguments stay empty.

**2.3 Get trip.** Add a **Data Table** node, rename it `Get trip`. Operation: **Get row(s)**. Table: `trips`.
Add a condition: `session_id` **equals** `{{ $json.session_id }}`.
Then open the node's **Settings** tab and turn on **Always Output Data**.

*What is happening:* the tool loads this conversation's saved trip. On the very first message there is no row
yet; *Always Output Data* makes the node pass on one empty item instead of stopping the workflow, and the code
treats that as a new trip.

**2.4 Get road events.** Another **Data Table** node, named `Get road events`. Operation: **Get row(s)**.
Table: `road_events`. Condition: `session_id` **equals**
`{{ $('When Executed by Another Workflow').first().json.session_id }}`. Turn on **Always Output Data**.

*What is happening:* loads every problem the simulator has injected into this trip, so tools see the
"current state of the road".

**2.5 Route by tool.** Add a **Switch** node named `Route by tool`, mode **Rules**. Add 9 rules, each:
`{{ $('When Executed by Another Workflow').first().json.tool }}` **is equal to** one of:
`get_vehicle`, `get_routes`, `get_traffic_reserve`, `plan_stops`, `check_stop`, `run_checks`,
`propose_change`, `apply_change`, `discard_change`. Turn on **Rename Output** for each and use the tool name.

*What is happening:* one toolbox, nine doors. The Switch sends the call to the Code node for that tool. On the
canvas you can now *see* every tool the agent has.

**2.6 The nine tool nodes.** For each output of the Switch add a **Code** node:

| Node name | Paste the whole file |
| --- | --- |
| `Tool: get_vehicle` | `code/n8n/tools/get_vehicle.js` |
| `Tool: get_routes` | `code/n8n/tools/get_routes.js` |
| `Tool: get_traffic_reserve` | `code/n8n/tools/get_traffic_reserve.js` |
| `Tool: plan_stops` | `code/n8n/tools/plan_stops.js` |
| `Tool: check_stop` | `code/n8n/tools/check_stop.js` |
| `Tool: run_checks` | `code/n8n/tools/run_checks.js` |
| `Tool: propose_change` | `code/n8n/tools/propose_change.js` |
| `Tool: apply_change` | `code/n8n/tools/apply_change.js` |
| `Tool: discard_change` | `code/n8n/tools/discard_change.js` |

Mode: **Run Once for All Items**. Language: **JavaScript**.

*What is happening:* each file has four parts, marked with comments:

1. **DATA**: the corridor (2 routes, 12 chargers) and the 2 cars, copied from `data/*.json`.
2. **CORE**: the maths: range, traffic-aware reserve (15/20/25%), energy per road segment, charging time with
   a slow-down above 80%, the stop planner with a Plan B per stop, and the two scores. This is a line-by-line
   port of the Python `dynamic/core`, and `code/test/run_tests.mjs` checks it gives the same plans as Python on
   320 trips.
3. **INPUTS**: reads the trigger, `Get trip` and `Get road events`.
4. **TOOL**: the tool itself. It returns `{ result, save }`: `result` is what the AI sees, `save` is the updated
   trip (or `null` if nothing changed).

n8n Code nodes cannot import code from each other, which is why DATA and CORE are repeated in each file.

What each tool does:

| Tool | Offered to the AI? | What it does |
| --- | --- | --- |
| get_vehicle | yes | Finds the car (Nexon or BE 6). Unknown car → error with "ask the driver, do not guess" |
| get_routes | yes | Both routes with length and estimated drive time at that departure time |
| get_traffic_reserve | yes | Traffic level per road section and the reserve kept for it |
| plan_stops | yes | Runs the planner, starts a fresh trip, saves it |
| check_stop | yes | Live status + reliability + night-confidence score (with reasons) for one stop |
| run_checks | yes | The reflection step: re-checks every remaining stop from where the car is now and returns *triggers* |
| propose_change | yes | Prepares a Plan B switch or a full re-plan and stores it as **pending**. Does not apply it. Counts re-plans; at 5 it hands back |
| apply_change | **no** | Applies the pending change. Only the approval gate calls it, after the driver types yes |
| discard_change | **no** | Throws the pending change away after the driver types no |

**2.7 Tool output.** Add a **No Operation, do nothing** node named `Tool output` and connect **all nine** Code
nodes into it.

*What is happening:* only one tool runs per call, so this just gathers the nine paths back into one.

**2.8 Anything to save?** Add an **If** node named `Anything to save?`. Condition (Boolean):
`{{ !!$json.save }}` **is true**.

**2.9 Save trip.** On the **true** output add a **Data Table** node named `Save trip`. Operation:
**Upsert row(s)**. Table: `trips`. Match on `session_id` **equals** `{{ $json.save.session_id }}`.
Map each column manually to `{{ $json.save.<column> }}`, for example `plan` → `{{ $json.save.plan }}`,
for all 15 columns.

*What is happening:* "upsert" means update the row for this session if it exists, otherwise insert it. This is
how the agent's memory survives between messages.

**2.10 Return result.** Add an **Edit Fields (Set)** node named `Return result`. Connect both the **false**
output of the If node and the output of `Save trip` into it. Add one field: name `result`, type **Object**,
value `{{ $('Tool output').first().json.result }}`. Turn off *Include Other Input Fields*.

*What is happening:* the last node's output is what the calling workflow (the AI agent) receives. The agent
only gets `result`, never the internal `save` record.

**2.11 Test it by hand.** Open the trigger node, click the pencil (**Edit output**) in its output panel and
paste, then **Execute workflow**:

```json
[{ "tool": "get_vehicle", "session_id": "test-1", "car": "nexon", "battery_pct": 90 }]
```

Look at `Return result`: you should see the Nexon's specs. Repeat with each of these, in order:

```json
[{ "tool": "get_routes", "session_id": "test-1", "depart_time": "2026-12-05T06:00" }]
[{ "tool": "plan_stops", "session_id": "test-1", "route_id": "nh75_shiradi", "battery_pct": 90, "depart_time": "2026-12-05T06:00", "mode": "fastest" }]
[{ "tool": "check_stop", "session_id": "test-1", "stop_number": 1 }]
[{ "tool": "run_checks", "session_id": "test-1" }]
```

Expected: one stop, Hassan Bypass Supercharge at km 185, Plan B Channarayapatna, arrival 14:07 with 33%,
reliability 97, and `run_checks` returns `triggers: []`. Open the `trips` table: there is a row for `test-1`.
Afterwards, **unpin** the trigger data and delete the `test-1` row.

*What is happening:* you have just played the agent's part yourself. In Phase 3 the AI makes exactly these calls.

**2.12 Publish it.** Click **Publish** (top right; on older versions switch the **Active** toggle on).
Newer n8n only lets one workflow call another if the called workflow is published, and the agent always runs the
*published* version. **Publish again every time you change this workflow**, or the agent keeps using the old one.
(Otherwise the chat ends with "Workflow is not active and cannot be executed".)

---

## Phase 3 · Workflow "DynAmic — Agent", basic version (60 min)

```
When chat message received → AI Agent → Output filter
                               ├ Chat Model: Google Gemini
                               ├ Memory: Simple Memory
                               └ Tools: 7 × Call n8n Workflow Tool → "DynAmic — Tools"
```

**3.1** Create a workflow named **DynAmic — Agent**. Add the trigger **When chat message received**
(the Chat Trigger). In its options set **Response Mode** to *When Last Node Finishes*.

*What is happening:* this gives you a chat window (the **Open chat** button at the bottom of the editor).
Each message starts one execution. n8n gives every chat window a `sessionId`.

**3.2 AI Agent.** Add an **AI Agent** node after the trigger.
- Agent type (if asked): **Tools Agent**.
- Options → **System Message**: paste the text from `prompts/system-prompt.md`.
- Options → **Max Iterations**: `15`.

*What is happening:* this node *is* the agent loop. It sends the conversation to the model, the model picks a
tool, n8n runs it, feeds the result back, and repeats until the model writes a reply or hits 15 steps. The
system message holds the rules: which tool to use when, never compute numbers, always ask before changing
the plan, never say "safe".

**3.3 Chat Model: Google Gemini (free tier).** One plan uses about 10,000 tokens. Groq's free tier allows only
about 8,000 a minute, so we use Gemini, whose free tier allows far more per minute.

1. Get a free key at https://aistudio.google.com/apikey (sign in with a Google account → **Create API key**).
2. **Credentials → Create → Google Gemini (PaLM) API**. Paste the key, leave the host as it is, save.
3. Click the agent's **Chat Model** connector → **Google Gemini Chat Model** → that credential.
4. **Model**: the newest *Flash* model in the list (for example `models/gemini-flash-latest` or
   `models/gemini-2.5-flash`). Avoid *Pro* models: their free limits are much lower.
5. **Options → Sampling Temperature** `0.1`.

*What is happening:* the model is the "brain" that chooses tools; low temperature keeps its choices consistent.
The free tier counts *requests* per minute (around 10) as well as tokens: one plan is about 7 requests, so
wait a few seconds between chat messages during the demo.

**3.4 Memory.** Click **Memory** → **Simple Memory** → Context Window Length `20`.

*What is happening:* the model remembers the last 20 messages of this chat (your answers, its questions).
The *trip* itself lives in the `trips` table, so even if chat memory is trimmed the plan is not lost.

**3.5 Tools.** Click **Tool** and add a **Call n8n Workflow Tool**. Repeat seven times, one per row below.
For each one:
- **Name**: the tool name. **Description**: copy from the table.
- **Workflow**: *From list* → `DynAmic — Tools`. n8n then shows the trigger's input fields.
- `tool`: type the tool name as fixed text.
- `session_id`: `{{ $('When chat message received').first().json.sessionId }}`
- For the AI-filled inputs in the table: click the small ✨ button next to the field ("Let the model define
  this parameter"). n8n inserts a `$fromAI(...)` expression. Edit its description to the one in the table.
- Leave every other input empty.

| Name | Description | Inputs the AI fills (description) |
| --- | --- | --- |
| get_vehicle | Look up the car's battery size and consumption. Call first. If it fails, ask the driver which supported car they drive. | car (car name exactly as the driver said it); battery_pct (current battery %, 0 if unknown) |
| get_routes | List the route options with length and estimated drive time. | depart_time (departure, format 2026-12-05T06:00) |
| get_traffic_reserve | Traffic per road section for a route and the battery reserve kept for it. | route_id (from get_routes); depart_time |
| plan_stops | Plan charging stops with a Plan B for each. Starts a new trip. | route_id; battery_pct (current battery %); depart_time; mode (fastest or comfort) |
| check_stop | Live status, reliability and night-confidence scores, with reasons, for one planned stop. | stop_number (1 for the first stop) |
| run_checks | Re-check every remaining stop from where the car is now. Returns triggers (problems) with a suggested action. Call after planning and on every drive update. | reason (why you are checking, for example "after planning" or "drive update"). The tool ignores it; Gemini needs every tool to have at least one input |
| propose_change | Prepare a change to the plan and wait for the driver's yes or no. change_kind plan_b switches one stop to its Plan B; replan re-plans the rest of the trip. | change_kind (plan_b or replan); stop_number (stop to switch, 0 for replan); reason (the trigger in plain words) |

*What is happening:* each tool node is a "button" the model can press. The description is what the model reads
to decide when to press it; `$fromAI` lets the model fill the arguments. The session id is filled by n8n, not by
the model, so the model cannot touch another trip. `apply_change` and `discard_change` are deliberately **not**
here.

**3.6 Output filter.** Add a **Code** node after the AI Agent named `Output filter` and paste
`code/n8n/agent/output_filter.js`.

*What is happening:* the chat shows the last node's `output` field. This node rewrites "safe", "safer",
"safety" and so on, exactly like the Python app's filter, so the agent can never call a stop safe.

**3.7 Test.** **Save**, then **Open chat** and type:
`Plan my trip: Tata Nexon, 90%, leaving 5 Dec 6am`.
Expected (10 to 60 seconds): one stop at Hassan Bypass Supercharge (km 185), arrive 09:01 at 30%, charge to
85% in 31 min, Plan B Channarayapatna, reach Mangaluru about 14:07 with 33%, scores with reasons.

Then click the execution (Executions tab, or the log panel under the canvas) and open the AI Agent node:
you can see every tool the model chose, in order, with the inputs it gave and the results it got.
**This view is your best viva material** for "how does the agent decide?".

---

## Phase 4 · The approval gate (30 min)

Right now the AI could, in theory, decide a change is fine without asking. We make approval structural:
the driver's yes/no is caught by ordinary nodes before the AI runs, and only those nodes can apply a change.

```
When chat message received → Get trip → Approval gate → Route by decision ─approve→ Apply change → Tell agent: approved ─┐
                                                                            ├reject─→ Discard change → Tell agent: rejected ┤
                                                                            └agent──────────────────────────────────────────┴→ AI Agent → Output filter
```

**4.1** Remove the link between the chat trigger and the AI Agent.

**4.2 Get trip.** After the trigger add a **Data Table** node `Get trip`: Get row(s) from `trips` where
`session_id` equals `{{ $json.sessionId }}`. Settings: **Always Output Data** on.

**4.3 Approval gate.** A **Code** node named `Approval gate`, paste `code/n8n/agent/approval_gate.js`.

*What is happening:* if the trip has a pending change and the message starts with yes/ok/approve, the route is
`approve`; with no/reject, `reject`; anything else goes to the AI as normal.

**4.4 Route by decision.** A **Switch** named `Route by decision` with three rules on `{{ $json.route }}`:
equals `approve`, `reject`, `agent` (rename outputs the same).

**4.5 Approve path.** Add an **Execute Workflow** node (not the tool version) named `Apply change`:
workflow `DynAmic — Tools`, inputs `tool` = `apply_change`, `session_id` = `{{ $json.sessionId }}`.
Then a **Code** node `Tell agent: approved` with `code/n8n/agent/tell_agent_approved.js`.

**4.6 Reject path.** Same pattern: Execute Workflow `Discard change` (`tool` = `discard_change`), then Code
`Tell agent: rejected` with `code/n8n/agent/tell_agent_rejected.js`.

**4.7** Connect `Tell agent: approved`, `Tell agent: rejected` and the `agent` output of the Switch into the
**AI Agent**. In the AI Agent set **Source for Prompt** to *Define below* and the prompt to
`{{ $json.chatInput }}`. In **Simple Memory** set **Session ID** to *Define below*: `{{ $json.sessionId }}`.

*What is happening:* the AI now receives either the driver's own words, or a system note such as
"[Driver approved the change. It has been applied: switched Hassan to Channarayapatna...] Call run_checks".
The AI can *propose*; only the driver's message, through plain nodes, can *apply*. This is the strongest
answer to "when is human approval needed, and how do you enforce it?".

**4.8 Test.** New chat: `Plan my trip: Tata Nexon, 40%, 6am`. The plan has Nelamangala (km 28) and Sakleshpur
(km 225). The agent should notice Sakleshpur's reliability of 37 (no live status, 3 failure reports), propose
its Plan B (Hassan) and ask. Reply `yes`. Check the execution: it went through `Apply change`, not through an
AI decision.

---

## Phase 5 · Workflow "DynAmic — Drive simulator" (40 min)

```
On form submission → Get all trips → Move car and build event → Update trip → Event? ─yes→ Insert road event → Show message
                                                                                    └no────────────────────────↗
```

**5.1** Create a workflow **DynAmic — Drive simulator**. Add **On form submission** (Form Trigger) and keep that
exact node name (the Code node reads `$('On form submission')`).
Form title: `Drive simulator`. Fields (labels must match exactly):

| Label | Type | Options |
| --- | --- | --- |
| Drive to km | Number | required |
| Event | Dropdown | No event · Charger goes offline · Charger has a queue · Charger back online · Heavy traffic on a road section · Consumption up 30% (AC, headwind) · Delay (accident, roadworks); required |
| Charger | Dropdown | Nelamangala NH75 Fast Hub · Kunigal Highway Plaza · Channarayapatna Dhaba Charger · Hassan Bypass Supercharge · Sakleshpur Hill Stop · Gundya Ghat Base · Uppinangady Junction Charger · BC Road Service Point · Mangaluru City Charge · Belur Temple Town Charger · Mudigere Estate Charger · Ujire Town Charger |
| Queue minutes | Number | |
| Road section | Dropdown | Bengaluru to Nelamangala · Sakleshpur to Gundya (ghat) · Gundya to Uppinangady · Uppinangady to BC Road · BC Road to Mangaluru |
| Delay minutes | Number | |

Set **Respond When** to *Workflow Finishes*.

**5.2 Get all trips.** **Data Table** node `Get all trips`: Get row(s) from `trips`, no conditions, return all.
**Always Output Data** on.

**5.3 Move car and build event.** Add a **Code** node and **rename it exactly** `Move car and build event`
(later nodes refer to it by this name). Paste `code/n8n/simulator/move_car.js`.

*What is happening:* it takes the most recently updated trip and drives the car from where it is to "Drive to
km" using the same energy maths as the planner, charging at any planned stop it passes. So battery and clock
come out realistic (for example km 120 at about 08:11 with 51%). Then it turns the chosen event into a road
event row.

**5.4 Update trip.** **Data Table** node `Update trip`: Update row(s) in `trips` where `session_id` equals
`{{ $json.session_id }}`. Set `position_km`, `battery_pct`, `clock`, `consumption_factor`, `completed`, `status`
to `{{ $json.update.<column> }}`.

**5.5 Event?** **If** node: `{{ !!$('Move car and build event').first().json.event }}` is true.

**5.6 Insert road event.** On *true*: **Data Table** node, Insert row into `road_events`, each column
`{{ $('Move car and build event').first().json.event.<column> }}`.

**5.7 Show message.** Add an **n8n Form** node with Page Type **Form Ending**, connected from `Insert road
event` and from the *false* output of `Event?`. Completion text:
`{{ $('Move car and build event').first().json.message }}`.

**5.8** Save and **activate** (or **Publish**, depending on your n8n version) this workflow, then copy the
form's **Production URL** and open it in a second browser tab.

*What is happening:* the form is your "road". In the chat you are the driver; in the form you are the world.
The agent never sees the form; it only notices problems when it runs `run_checks`, exactly like the Python
agent re-checking every 20 km.

**5.9 Test the full story** (this is your demo):

1. Chat: `Plan my trip: Tata Nexon, 90%, leaving 5 Dec 6am` → plan with Hassan.
2. Form: Drive to km `120`, Event `Charger goes offline`, Charger `Hassan Bypass Supercharge`.
   Message: car at km 120 at about 08:11 with 51%.
3. Chat: `drive update` → agent runs `run_checks`, finds Hassan offline, proposes Plan B Channarayapatna,
   shows old vs new arrival, asks yes/no.
4. Chat: `yes` → applied by the gate; agent re-checks and confirms.
5. Form: Drive to km `352`, `No event` → "charged at Channarayapatna ... arrived".

---

## Phase 6 · Hardening (30 min)

**6.1 Errors the agent can recover from.** Tools already return `{ ok: false, error, hint }` for bad input
(unknown car, wrong date format, missing stop). The model reads that and asks the driver. Try:
`Plan a trip in a Tesla Roadster`.

**6.2 Errors it cannot.** On the AI Agent node: Settings → **On Error** → *Continue (using error output)*.
Connect the error output to an **Edit Fields** node named `Error reply` with one field `output` =
`The live model hit a problem ({{ $json.error }}). The free model tier limits requests per minute, so wait a minute and try again.`

**6.3 Limits.** Max Iterations 15 (agent), re-plan limit 5 (inside `propose_change`), approval gate (Phase 4).
These are your "execution limits" from the course guidelines.

**6.4 Sticky notes.** Add a sticky note over each group of nodes saying what it does in one line
(for example "Approval gate: the driver's yes/no is handled here, never by the AI"). Graders read canvases.

**6.5 Run all six test cases** from the plan, section 7.

---

## Phase 7 · Export and submit (20 min)

1. In each workflow: remove any pinned test data.
2. Menu (⋯) → **Download**. Save the three files in this folder's `workflows/` as `DynAmic-Agent.json`,
   `DynAmic-Tools.json`, `DynAmic-Drive-simulator.json`. Exports contain no API keys.
3. Take screenshots of the three canvases and of the demo chat (steps 3 and 4 above) into `docs/screenshots/`.
4. Commit: `git add -A && git commit -m "Add n8n workflows"`.

---

## Phase 8 · Connect the React app (15 min in n8n)

The React app in `frontend/` is a friendlier face on the same workflows: chat with approve/reject buttons, a
route strip that moves the car, stop cards with scores, drive buttons, and a list of the tools the agent used
with a link to each run in n8n. n8n stays the brain; React only calls three URLs.

| React needs | Comes from |
| --- | --- |
| Send a chat message, get the reply + tools used | `DynAmic — Agent`, through its Chat Trigger made public |
| The trip (plan, position, pending change) | `DynAmic — Web API`: `GET /webhook/dynamic/trip?sessionId=…` |
| Move the car / cause a problem | `DynAmic — Web API`: `POST /webhook/dynamic/drive` |

**8.1 Import the Web API workflow.** Workflows → **Import from file** → `workflows/DynAmic — Web API.json`.
It already points at your `trips` and `road_events` tables. It contains two small flows:
- *Trip webhook → Get trip (API) → Get road events (API) → Trip state → Respond with trip*
- *Drive webhook → Get all trips → Move car and build event → Update trip → Event? → Insert road event → Respond*
The drive flow reuses `move_car.js` (the same code as your form): it notices it was called by `Drive webhook`
instead of the form and reads the request body. **Publish** it.

**8.2 Make the agent's chat reachable.** In **DynAmic — Agent**:
1. **When chat message received** → turn on **Make Chat Publicly Available** → Mode **Embedded Chat** →
   Authentication **None** → Options → **Allowed Origins (CORS)** `*`.
2. **AI Agent** → Options → **Add Option** → **Return Intermediate Steps** → on.
3. **Output filter** → replace the code with the new `code/n8n/agent/output_filter.js`. It still removes "safe",
   and now also returns the tools the agent used (`steps`), the approval gate's decision (`gate`) and this run's
   id (`executionId`), so React can show them and link to the run.
4. **Publish**.

*What is happening:* the chat trigger already has a URL (`/webhook/<id>/chat`); making it public lets an app
other than n8n's own chat window post to it. "Return Intermediate Steps" makes the AI Agent hand over the list
of tool calls instead of only the final text.

**8.3 Optional: comfort mode.** In the **plan_stops** tool node, click ✨ on `mode` too (description: *fastest,
or comfort if the driver asks for comfortable or well-lit stops*). Without it, every plan uses fastest mode.

**8.4 Run the app.**

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. `.env` already holds your chat id and Agent workflow id (from your export).
The dev server forwards `/n8n/...` to http://localhost:5678, so no browser CORS problems.

**8.5 The live-demo switch.** Tick **Watch it live in n8n** in the app to use n8n's *test* URL. Then, before each
message, click **Execute workflow** in the DynAmic — Agent tab: n8n waits for one request, and when you send
from React you can watch the canvas light up node by node. Without the switch, everything runs on the published
workflow and every reply has an **Open this run in n8n** link that opens exactly that run.

**8.6 Test without using model quota.** `node code/test/mock_n8n.mjs` starts a stand-in for n8n on port 5679 that
runs the same Code-node files with a scripted agent instead of Gemini. Start the app against it with
`N8N_URL=http://localhost:5679 npm run dev`.

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| `Referenced node doesn't exist` / `node 'Get trip' hasn't been executed` | A node name does not match, or *Always Output Data* is off on a Data Table node |
| Tool returns `The car is not known yet` | The model skipped `get_vehicle`. Check the system message is pasted fully |
| "Rate limit", "quota exceeded" or "too many requests" | Free-tier limit of the model. With Gemini: wait a minute (requests per minute) or until tomorrow (requests per day), or pick a *Flash-Lite* model, which allows more requests |
| Gemini error about a tool's parameters being empty | Every tool needs at least one ✨ input. Give `run_checks` the `reason` input (step 3.5) |
| The agent changes the plan without asking | It can't: changes are only *proposed*. Check `pending` in `trips`; only the gate applies it |
| Plan looks wrong | Run `node code/test/run_tests.mjs` to confirm the code; check the Data Table row's `position_km` and `road_events` |
| "Workflow is not active and cannot be executed" | Publish (activate) **DynAmic — Tools**, and publish again after every change to it. If you chat through the chat's own URL instead of **Open chat**, publish **DynAmic — Agent** too |
| A fix to a tool seems to have no effect | The agent runs the *published* version of DynAmic — Tools: publish again |
| Start a demo again | Click **New chat** (new session) and, if you like, delete old rows in both tables |
