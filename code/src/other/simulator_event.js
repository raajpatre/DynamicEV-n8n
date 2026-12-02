// Workflow "DynAmic — Drive simulator", node "Move car and build event".
// (The CORE block above is pasted in by the build script, so this node can do the energy maths.)
// 1. Moves the car from where it is now to "Drive to km", charging at any planned stop it passes,
//    using the same maths as the planner (so battery and clock are realistic).
// 2. Optionally creates a road event (charger offline, queue, heavy traffic...) for the agent to notice.
// The same code serves the form (workflow "DynAmic — Drive simulator") and the React app's webhook
// (workflow "DynAmic — Web API"): whichever trigger exists in this workflow provides the input.
let f, wantSession = null;
try { f = $('On form submission').first().json; }
catch (e) {
  const body = $('Drive webhook').first().json.body || {};
  wantSession = body.sessionId || null;
  f = { "Drive to km": body.driveToKm, "Event": body.event || "No event", "Charger": body.charger,
        "Queue minutes": body.queueMinutes, "Road section": body.roadSection, "Delay minutes": body.delayMinutes };
}
const trips = $('Get all trips').all().map((i) => i.json).filter((r) => r && r.session_id);
if (!trips.length) throw new Error("No trip yet. Plan a trip in the chat first.");
const row = wantSession ? trips.find((r) => r.session_id === wantSession)
                        : trips.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];   // latest trip
if (!row) throw new Error(`No trip for session ${wantSession}. Plan a trip in the chat first.`);
const trip = loadTrip(row, row.session_id);
if (!trip.plan) throw new Error("The latest trip has no plan yet. Finish planning in the chat first.");

const CHARGERS = Object.fromEntries(DATA.chargers.map((c) => [c.name, c.id]));
const SEGMENTS = { "Bengaluru to Nelamangala": "S1", "Sakleshpur to Gundya (ghat)": "S6", "Gundya to Uppinangady": "S7",
                   "Uppinangady to BC Road": "S8", "BC Road to Mangaluru": "S9" };
const route = routeWithChargers(trip.route_id);
const hasEvent = f["Event"] && f["Event"] !== "No event";
// "Drive to km" at or behind the car means: stay here (useful to inject an event without moving).
const target = Math.max(trip.position_km, Math.min(Number(f["Drive to km"] || 0), route.length_km));
if (target === trip.position_km && !hasEvent) throw new Error(`The car is already at km ${trip.position_km}. Pick a km further along, or choose an event.`);

// --- drive, charging at planned stops on the way
let pos = trip.position_km, soc = trip.battery_pct, clock = toMin(trip.clock);
const cf = f["Event"] === "Consumption up 30% (AC, headwind)" ? 1.3 : trip.consumption_factor;
const log = [];
for (const [, s] of remainingStops(trip)) {
  if (s.km > target) break;
  const tr = traverse(trip.car, route, pos, s.km, clock, cf, {});
  soc -= tr.energy_pct; clock = tr.arrival;
  const charger = route.chargers.find((c) => c.id === s.charger_id);
  const mins = chargeMinutes(trip.car, charger, Math.max(soc, 0), s.target_pct);
  log.push(`charged at ${s.name} from ${Math.round(soc)}% to ${s.target_pct}% (${Math.round(mins)} min)`);
  soc = s.target_pct; clock += mins; pos = s.km;
  trip.completed.push(s.charger_id);
}
if (target > pos) {
  const tr = traverse(trip.car, route, pos, target, clock, cf, {});
  soc -= tr.energy_pct; clock = tr.arrival;
}
if (f["Event"] === "Delay (accident, roadworks)") clock += Number(f["Delay minutes"] || 30);

const update = { position_km: target, battery_pct: r1(soc), clock: fmt(clock), consumption_factor: cf,
                 completed: JSON.stringify(trip.completed), status: target >= route.length_km ? "arrived" : "driving" };

// --- optional road event
let event = null;
const ch = CHARGERS[f["Charger"]];
switch (f["Event"]) {
  case "Charger goes offline": event = { kind: "charger", target: ch, value: "offline", wait_min: 0 }; break;
  case "Charger has a queue": event = { kind: "charger", target: ch, value: "occupied", wait_min: Number(f["Queue minutes"] || 30) }; break;
  case "Charger back online": event = { kind: "charger", target: ch, value: "available", wait_min: 0 }; break;
  case "Heavy traffic on a road section": event = { kind: "traffic", target: SEGMENTS[f["Road section"]], value: "heavy", wait_min: 0 }; break;
}
if (event) event.session_id = trip.session_id;

const message = (soc <= 0 ? "The battery ran out before this point. " : "") +
  `Car is ${target > trip.position_km ? "now" : "still"} at km ${target} at ${hm(update.clock)} with ${Math.round(soc)}% battery` +
  (log.length ? ` (${log.join("; ")})` : "") + (event ? `. Event: ${f["Event"]}${event.kind === "charger" ? " at " + f["Charger"] : ""}` : "") +
  ". Go back to the chat and type: drive update";
return [{ json: { session_id: trip.session_id, update, event, message, ok: true } }];
