// A stand-in for your n8n, for developing and testing the React app without using model quota.
// It serves the same three endpoints and runs the SAME Code-node files from code/n8n/, but a simple
// scripted "agent" replaces Gemini. Run:  node code/test/mock_n8n.mjs   (listens on :5679)
// then start the frontend with:          N8N_URL=http://localhost:5679 npm run dev
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const n8nDir = path.resolve(here, "../n8n");
const CHAT_ID = process.env.CHAT_ID || "315ec3de-f4d2-4ced-a004-7567b5df2a2e";
const db = { trips: [], road_events: [] };
let tick = 0, execution = 100;

function runNode(rel, nodes, extra = {}) {
  const code = fs.readFileSync(path.join(n8nDir, rel), "utf8");
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`Referenced node doesn't exist: ${name}`);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  const $input = { first: () => ({ json: nodes.$input?.[0] }) };
  return new Function("$", "$input", "$execution", "$workflow", code)($, $input, { id: String(extra.exec || 0) }, { id: "mockAgent" })[0].json;
}
const rowsFor = (sid) => db.trips.filter((r) => r.session_id === sid);
function tool(name, args, sid) {
  const res = runNode(`tools/${name}.js`, {
    "When Executed by Another Workflow": [{ tool: name, session_id: sid, ...args }],
    "Get trip": rowsFor(sid).length ? rowsFor(sid) : [{}],
    "Get road events": db.road_events.filter((e) => e.session_id === sid).length ? db.road_events.filter((e) => e.session_id === sid) : [{}],
  });
  if (res.save) {
    const i = db.trips.findIndex((r) => r.session_id === sid);
    const row = { ...(i >= 0 ? db.trips[i] : {}), ...res.save, updatedAt: String(++tick).padStart(6, "0") };
    if (i >= 0) db.trips[i] = row; else db.trips.push(row);
  }
  return res.result;
}

// ---- scripted agent: same tool order as the system prompt tells Gemini to use
function agent(sid, text) {
  const steps = [];
  const call = (name, args = {}) => { const result = tool(name, args, sid); steps.push({ tool: name, input: args, result }); return result; };
  const say = (output) => ({ output, steps });
  const handle = (checks) => {
    const t = checks.triggers?.[0];
    if (!t) return null;
    const kind = ["charger_offline", "charger_occupied", "low_score"].includes(t.type) ? "plan_b" : "replan";
    let p = call("propose_change", { change_kind: kind, stop_number: t.stop_number || 0, reason: t.detail });
    if (p.no_backup) p = call("propose_change", { change_kind: "replan", stop_number: 0, reason: t.detail });
    if (p.handed_back) return say(`I've used all 5 re-plans, so I'm handing the trip back to you. Latest problem: ${t.detail}.`);
    return say(`**${t.detail}.**\n\nI'd like to ${p.change}. Right now you'd arrive ${p.current.arrive} with ${Math.round(p.current.arrive_pct)}%; ` +
      `with the change you'd arrive ${p.proposed.arrival_time.slice(-5)} with ${Math.round(p.proposed.arrival_pct)}%.\n\nShall I make this change? Reply yes or no.`);
  };
  const summary = (checks) => {
    const s = checks.remaining_stops || [];
    return say((s.length ? s.map((x) => `- **${x.name}** (km ${x.km}): arrive ${x.arrive} with ${Math.round(x.arrive_pct)}%, charge to ${x.charge_to_pct}% in ${x.charge_min} min. ` +
      `Reliability ${x.reliability?.value} because ${x.reliability?.reasons?.[0]}. Plan B: ${x.plan_b || "none"}.`).join("\n") : "No more charging stops needed.") +
      `\n\nYou'll reach Mangaluru around ${checks.predicted_arrival.time} with about ${Math.round(checks.predicted_arrival.battery_pct)}%. (Charger data in this demo is simulated.)`);
  };
  if (text.startsWith("[Driver")) { const c = call("run_checks", { reason: "after approval" }); return handle(c) || summary(c); }
  if (/drive update|status|check/i.test(text)) { const c = call("run_checks", { reason: "drive update" }); return handle(c) || summary(c); }
  const m = text.match(/(\d{1,3})\s*%/);
  const carName = /be ?6|mahindra/i.test(text) ? "Mahindra BE 6" : /nexon/i.test(text) ? "Tata Nexon" : (text.match(/in an? ([A-Za-z0-9 ]+?),/) || [])[1] || text;
  const v = call("get_vehicle", { car: carName, battery_pct: m ? Number(m[1]) : 0 });
  if (!v.ok) return say(`I don't have data for that car. I can plan for: ${v.supported_cars.join(" or ")}. Which one are you driving?`);
  if (!m) return say("What's your battery level right now (in %)?");
  const t = text.match(/(\d{1,2})(?::(\d\d))?\s*(am|pm)/i);
  let h = t ? Number(t[1]) % 12 + (/pm/i.test(t[3]) ? 12 : 0) : 6;
  const dep = `2026-12-05T${String(h).padStart(2, "0")}:${t?.[2] || "00"}`;
  const routes = call("get_routes", { depart_time: dep }).routes;
  const best = [...routes].sort((a, b) => a.est_drive_min - b.est_drive_min)[0];
  call("get_traffic_reserve", { route_id: best.route_id, depart_time: dep });
  const plan = call("plan_stops", { route_id: best.route_id, battery_pct: Number(m[1]), depart_time: dep, mode: /comfort|well-lit/i.test(text) ? "comfort" : "fastest" });
  (plan.stops || []).forEach((_, i) => call("check_stop", { stop_number: i + 1 }));
  const c = call("run_checks", { reason: "after planning" });
  return handle(c) || summary(c);
}

function chat(body) {
  const sid = body.sessionId;
  const gate = runNode("agent/approval_gate.js", { "When chat message received": [{ sessionId: sid, chatInput: body.chatInput }],
    "Get trip": rowsFor(sid).length ? rowsFor(sid) : [{}] });
  let input = body.chatInput;
  if (gate.route !== "agent") {
    const result = tool(gate.route === "approve" ? "apply_change" : "discard_change", {}, sid);
    input = runNode(`agent/tell_agent_${gate.route === "approve" ? "approved" : "rejected"}.js`,
      { "Approval gate": [gate], [gate.route === "approve" ? "Apply change" : "Discard change"]: [{ result }] }).chatInput;
  }
  const out = agent(sid, input);
  const exec = ++execution;
  return runNode("agent/output_filter.js", { $input: [{ output: out.output,
    intermediateSteps: out.steps.map((s) => ({ action: { tool: s.tool, toolInput: s.input }, observation: JSON.stringify([{ result: s.result }]) })) }],
    "Approval gate": [gate] }, { exec });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let raw = ""; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const reply = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }); res.end(JSON.stringify(obj)); };
  try {
    await new Promise((r) => setTimeout(r, 400));     // feel a little like a real network call
    if (url.pathname.endsWith(`/${CHAT_ID}/chat`)) return reply(200, chat(body));
    if (url.pathname === "/webhook/dynamic/trip") {
      const sid = url.searchParams.get("sessionId");
      return reply(200, runNode("web-api/trip_state.js", { "Trip webhook": [{ query: { sessionId: sid } }],
        "Get trip (API)": rowsFor(sid).length ? rowsFor(sid) : [{}],
        "Get road events (API)": db.road_events.filter((e) => e.session_id === sid).length ? db.road_events.filter((e) => e.session_id === sid) : [{}] }));
    }
    if (url.pathname === "/webhook/dynamic/drive") {
      const r = runNode("simulator/move_car.js", { "Drive webhook": [{ body }], "Get all trips": db.trips.length ? db.trips : [{}] });
      const i = db.trips.findIndex((x) => x.session_id === r.session_id);
      db.trips[i] = { ...db.trips[i], ...r.update, updatedAt: String(++tick).padStart(6, "0") };
      if (r.event) db.road_events.push(r.event);
      return reply(200, r);
    }
    reply(404, { message: "Not found" });
  } catch (e) {
    reply(500, { message: e.message });
  }
});
server.listen(Number(process.env.PORT || 5679), () => console.log("mock n8n on http://localhost:" + (process.env.PORT || 5679)));
