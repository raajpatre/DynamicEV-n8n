// Tests for the paste-ready Code-node files, run outside n8n with a tiny fake of n8n's `$()` API
// and in-memory Data Tables. Run: node code/build.mjs && node code/test/run_tests.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const n8nDir = path.resolve(here, "../n8n");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("  ok  " + name); };

// ---- fake n8n: run a Code node with the outputs of earlier nodes available through $('Node name')
function runNode(rel, nodes) {
  const code = fs.readFileSync(path.join(n8nDir, rel), "utf8");
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`node "${name}" not provided to ${rel}`);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items, item: items[0] };
  };
  const $input = { first: () => ({ json: nodes.$input?.[0] }), all: () => (nodes.$input || []).map((json) => ({ json })) };
  return new Function("$", "$input", code)($, $input)[0].json;
}

// ---- fake Data Tables + the "DynAmic — Tools" workflow wiring
const db = { trips: [], road_events: [] };
let clock = 0;
function callTool(tool, args = {}, session_id = "chat-1") {
  const trip = db.trips.filter((r) => r.session_id === session_id);
  const events = db.road_events.filter((r) => r.session_id === session_id);
  const res = runNode(`tools/${tool}.js`, {
    "When Executed by Another Workflow": [{ tool, session_id, ...args }],
    "Get trip": trip.length ? trip : [{}],            // "Always Output Data" gives one empty item
    "Get road events": events.length ? events : [{}],
  });
  if (res.save) {                                    // Data Table upsert on session_id
    const i = db.trips.findIndex((r) => r.session_id === session_id);
    const row = { ...(i >= 0 ? db.trips[i] : {}), ...res.save, updatedAt: String(++clock).padStart(6, "0") };
    if (i >= 0) db.trips[i] = row; else db.trips.push(row);
  }
  return res.result;
}
function simulate(form) {
  const r = runNode("simulator/move_car.js", { "On form submission": [form], "Get all trips": db.trips.length ? db.trips : [{}] });
  const i = db.trips.findIndex((x) => x.session_id === r.session_id);
  db.trips[i] = { ...db.trips[i], ...r.update, updatedAt: String(++clock).padStart(6, "0") };
  if (r.event) db.road_events.push(r.event);
  return r;
}
const gate = (chatInput, session_id = "chat-1") => runNode("agent/approval_gate.js", {
  "When chat message received": [{ sessionId: session_id, chatInput }],
  "Get trip": db.trips.filter((r) => r.session_id === session_id).length ? db.trips.filter((r) => r.session_id === session_id) : [{}] });

console.log("Parity with the Python core");
const py = JSON.parse(fs.readFileSync(path.join(here, "python_plans.json"), "utf8"));
const coreSrc = fs.readFileSync(path.join(n8nDir, "tools/plan_stops.js"), "utf8").split("// ===== TOOL =====")[0]
  .replace(/^const IN = [\s\S]*$/m, "");
const lib = new Function("$", coreSrc.split("// INPUTS")[0] + "; return { DATA, planStops, routeWithChargers, scoreReliability, scoreNightConfidence };")();
test(`plan_stops matches Python on ${py.length} trips (cars × battery × time × mode × route × consumption)`, () => {
  const cars = Object.fromEntries(lib.DATA.cars.map((c) => [c.id, c]));
  for (const f of py) {
    const js = lib.planStops(cars[f.car], f.pct, lib.routeWithChargers(f.route), f.dep, f.mode, { cf: f.cf });
    const tag = `${f.car} ${f.pct}% ${f.dep} ${f.mode} ${f.route} cf=${f.cf}`;
    assert.equal(js.ok, f.plan.ok, tag);
    assert.deepEqual(js.stops.map((s) => s.charger_id), f.plan.stops.map((s) => s.charger_id), tag);
    js.stops.forEach((s, i) => {
      const p = f.plan.stops[i];
      assert.equal(s.target_pct, p.target_pct, tag);
      assert.ok(Math.abs(s.arrival_pct - p.arrival_pct) <= 0.11, tag);
      assert.equal(s.arrival_time, p.arrival_time, tag);
      assert.equal(s.plan_b?.charger_id ?? null, p.plan_b?.charger_id ?? null, tag);
    });
    if (f.plan.arrival_time) assert.equal(js.arrival_time, f.plan.arrival_time, tag);
  }
});
test("scores match Python (reliability, night confidence)", () => {
  const s = JSON.parse(fs.readFileSync(path.join(here, "python_scores.json"), "utf8"));
  assert.deepEqual(lib.scoreReliability({ power_kw: 25 }, null, { rating: 3.6, count: 8, recent_failures: 2 }), s.rel);
  assert.deepEqual(lib.scoreNightConfidence({ place: { lit: true, staffed: false }, hours: [7, 21] }, "2026-12-05T22:10"), s.night);
});

console.log("Tools workflow, end to end (charger goes offline mid-drive)");
test("unknown car is refused, not guessed", () => {
  const r = callTool("get_vehicle", { car: "Tesla Roadster" });
  assert.equal(r.ok, false); assert.match(r.hint, /do not guess/i);
});
test("car names are matched forgivingly, but only to the two real cars", () => {
  for (const name of ["Tata Nexon", "nexon", "Nexon EV Long Range", "TATA NEXON EV", "tata nexon ev (long range)"])
    assert.equal(callTool("get_vehicle", { car: name }, "cars").car, "Tata Nexon EV (Long Range)", name);
  for (const name of ["BE6", "Mahindra BE 6", "mahindra be-6", "be 6 79kwh"])
    assert.equal(callTool("get_vehicle", { car: name }, "cars").car, "Mahindra BE 6 (79 kWh)", name);
  for (const name of ["Tata Tigor EV", "MG ZS EV", "Hyundai Kona", "", "Mahindra XUV400"]) {
    const r = callTool("get_vehicle", { car: name }, "cars");
    assert.equal(r.ok, false, name);
    assert.deepEqual(r.supported_cars, ["Tata Nexon EV (Long Range)", "Mahindra BE 6 (79 kWh)"]);
  }
});
test("plan_stops refuses before the car is known", () => assert.equal(callTool("plan_stops", { route_id: "nh75_shiradi", battery_pct: 90, depart_time: "2026-12-05T06:00" }).ok, false));
test("planning: vehicle → routes → traffic → plan → check stop → checks pass", () => {
  assert.equal(callTool("get_vehicle", { car: "nexon", battery_pct: 90 }).ok, true);
  const routes = callTool("get_routes", { depart_time: "2026-12-05T06:00" }).routes;
  assert.equal(routes[0].route_id, "nh75_shiradi");
  assert.equal(callTool("get_traffic_reserve", { route_id: "nh75_shiradi", depart_time: "2026-12-05T06:00" }).ok, true);
  const plan = callTool("plan_stops", { route_id: "nh75_shiradi", battery_pct: 90, depart_time: "2026-12-05T06:00", mode: "fastest" });
  assert.deepEqual(plan.stops.map((s) => s.name), ["Hassan Bypass Supercharge"]);
  assert.equal(plan.arrival_time, "2026-12-05T14:07");
  assert.equal(callTool("check_stop", { stop_number: 1 }).reliability.value, 97);
  assert.equal(callTool("run_checks").triggers.length, 0);
});
test("bad inputs give clear errors", () => {
  assert.match(callTool("check_stop", { stop_number: 7 }).error, /no stop 7/i);
  assert.match(callTool("get_routes", { depart_time: "6am" }).error, /depart_time/);
});
test("simulator moves the car with realistic battery and time", () => {
  const r = simulate({ "Drive to km": 120, "Event": "Charger goes offline", "Charger": "Hassan Bypass Supercharge" });
  assert.match(r.message, /km 120 at 08:1\d with 5[01]% battery/);
  assert.deepEqual(db.road_events.at(-1), { kind: "charger", target: "C04", value: "offline", wait_min: 0, session_id: "chat-1" });
});
test("drive update: run_checks finds the offline charger", () => {
  const r = callTool("run_checks");
  assert.equal(r.triggers[0].type, "charger_offline"); assert.equal(r.car_now.km, 120);
});
test("chatting without yes/no goes to the agent", () => assert.equal(gate("what's the status?").route, "agent"));
test("propose_change waits for the driver and shows old vs new", () => {
  const r = callTool("propose_change", { change_kind: "plan_b", stop_number: 1, reason: "Hassan reported offline" });
  assert.equal(r.waiting_for_driver, true);
  assert.equal(r.change, "switch Hassan Bypass Supercharge -> Channarayapatna Dhaba Charger");
  assert.deepEqual(r.proposed.stops.map((s) => s.name), ["Channarayapatna Dhaba Charger"]);
});
test("approval gate: 'yes' is handled in code, then apply_change", () => {
  assert.equal(gate("Yes, switch").route, "approve");
  const r = callTool("apply_change");
  assert.equal(r.ok, true); assert.equal(r.to, "Channarayapatna Dhaba Charger");
  assert.equal(gate("yes").route, "agent");                      // nothing pending any more
  assert.equal(callTool("run_checks").triggers.length, 0);
});
test("simulator charges at the new stop and the car arrives", () => {
  const r = simulate({ "Drive to km": 352, "Event": "No event" });
  assert.match(r.message, /charged at Channarayapatna Dhaba Charger/);
  const t = db.trips.find((x) => x.session_id === "chat-1"); assert.equal(t.status, "arrived"); assert.ok(t.battery_pct > 20);
});
test("re-plan limit: after 5 changes the agent must hand back", () => {
  db.trips.find((x) => x.session_id === "chat-1").replan_count = 5;
  assert.equal(callTool("propose_change", { change_kind: "replan", reason: "test" }).handed_back, true);
});
test("a Plan B the car has already passed is not offered; the agent is told to re-plan", () => {
  callTool("get_vehicle", { car: "nexon" }, "passed");
  callTool("plan_stops", { route_id: "nh75_shiradi", battery_pct: 90, depart_time: "2026-12-05T06:00" }, "passed");
  runNode("simulator/move_car.js", { "Drive webhook": [{ body: { sessionId: "passed", driveToKm: 170 } }], "Get all trips": db.trips });
  const i = db.trips.findIndex((x) => x.session_id === "passed"); db.trips[i].position_km = 170;
  const r = callTool("propose_change", { change_kind: "plan_b", stop_number: 1, reason: "offline" }, "passed");
  assert.equal(r.no_backup, true); assert.match(r.message, /already passed/);
  const re = callTool("propose_change", { change_kind: "replan", stop_number: 0, reason: "offline" }, "passed");
  assert.equal(re.waiting_for_driver, true);
});
test("tell-agent nodes read the Tools workflow's { result }", () => {
  const r = runNode("agent/tell_agent_approved.js", { "Approval gate": [{ sessionId: "chat-1" }],
    "Apply change": [{ result: { ok: true, applied: "plan_b", from: "A", to: "B", arrival_time: "14:10", arrival_pct: 31 } }] });
  assert.match(r.chatInput, /switched A to B; new arrival 14:10 with 31%/);
});
test("rejecting a change clears it", () => {
  callTool("get_vehicle", { car: "be6" }, "chat-2");
  callTool("plan_stops", { route_id: "nh75_shiradi", battery_pct: 40, depart_time: "2026-12-05T06:00" }, "chat-2");
  callTool("propose_change", { change_kind: "replan", reason: "driver wants a different stop" }, "chat-2");
  assert.equal(gate("no thanks", "chat-2").route, "reject");
  assert.equal(callTool("discard_change", {}, "chat-2").ok, true);
});
test("output filter removes 'safe' wording and returns the agent's tool steps", () => {
  const code = fs.readFileSync(path.join(n8nDir, "agent/output_filter.js"), "utf8");
  const items = [{ json: { output: "This stop is safe and the safest option.", intermediateSteps: [
    { action: { tool: "get_vehicle", toolInput: { car: "nexon" } }, observation: JSON.stringify([{ result: { ok: true, car: "Tata Nexon EV (Long Range)" } }]) },
    { action: { tool: "run_checks", toolInput: {} }, observation: '{"result":{"ok":true,"triggers":[]}}' }] } }];
  const $ = (n) => { if (n === "Approval gate") return { first: () => ({ json: { route: "agent" } }) }; throw new Error("no node " + n); };
  const r = new Function("$", "$input", "$execution", "$workflow", code)($, { first: () => items[0] }, { id: "42" }, { id: "wf1" })[0].json;
  assert.equal(r.output, "This stop is within limits and the lowest-risk option.");
  assert.deepEqual(r.steps.map((s) => s.tool), ["get_vehicle", "run_checks"]);
  assert.equal(r.steps[0].result.car, "Tata Nexon EV (Long Range)");
  assert.deepEqual(r.steps[1].result.triggers, []);
  assert.equal(r.executionId, "42"); assert.equal(r.gate, "agent");
});

console.log("Web API workflow (used by the React app)");
const apiDrive = (body) => {
  const r = runNode("simulator/move_car.js", { "Drive webhook": [{ body }], "Get all trips": db.trips.length ? db.trips : [{}] });
  const i = db.trips.findIndex((x) => x.session_id === r.session_id);
  db.trips[i] = { ...db.trips[i], ...r.update, updatedAt: String(++clock).padStart(6, "0") };
  if (r.event) db.road_events.push(r.event);
  return r;
};
test("drive webhook moves the trip named by sessionId (not just the latest)", () => {
  callTool("get_vehicle", { car: "nexon" }, "react-1");
  callTool("plan_stops", { route_id: "nh75_shiradi", battery_pct: 90, depart_time: "2026-12-05T06:00" }, "react-1");
  callTool("get_vehicle", { car: "be6" }, "react-2");                       // a newer, different trip
  const r = apiDrive({ sessionId: "react-1", driveToKm: 60 });
  assert.equal(r.session_id, "react-1"); assert.match(r.message, /km 60/);
});
test("an event can be injected without moving the car", () => {
  const r = apiDrive({ sessionId: "react-1", driveToKm: 0, event: "Charger has a queue", charger: "Hassan Bypass Supercharge", queueMinutes: 35 });
  assert.match(r.message, /still at km 60/);
  assert.deepEqual(r.event, { kind: "charger", target: "C04", value: "occupied", wait_min: 35, session_id: "react-1" });
  assert.equal(callTool("run_checks", {}, "react-1").triggers[0].type, "charger_occupied");
});
test("trip state endpoint returns parsed objects", () => {
  const rows = (sid) => db.trips.filter((r) => r.session_id === sid);
  const r = runNode("web-api/trip_state.js", { "Trip webhook": [{ query: { sessionId: "react-1" } }],
    "Get trip (API)": rows("react-1"), "Get road events (API)": db.road_events.filter((e) => e.session_id === "react-1") });
  assert.equal(r.found, true); assert.equal(r.position_km, 60);
  assert.equal(r.plan.stops[0].name, "Hassan Bypass Supercharge");
  assert.deepEqual(r.events, [{ kind: "charger", target: "C04", value: "occupied", wait_min: 35 }]);
  const none = runNode("web-api/trip_state.js", { "Trip webhook": [{ query: { sessionId: "nope" } }], "Get trip (API)": [{}], "Get road events (API)": [{}] });
  assert.equal(none.found, false);
});
console.log(`\n${passed} passed`);
