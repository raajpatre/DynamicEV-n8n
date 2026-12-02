// TOOL propose_change(change_kind, stop_number, reason) — prepare a change to the plan (Plan B switch or a
// full re-plan of the rest of the trip). It is NOT applied: it waits in the trip as "pending" until the
// driver types yes or no in the chat. That decision is handled outside the AI, by the approval gate.
if (!TRIP.plan) return fail("There is no plan yet. Call plan_stops first.");
const reason = String(IN.reason || "conditions changed");
if (TRIP.replan_count >= MAX_REPLANS) {
  TRIP.status = "handed_back";
  return out({ ok: false, handed_back: true, message: `Re-plan limit (${MAX_REPLANS}) reached. Hand the trip back to the driver: explain the latest problem (${reason}) and the last plan, and let them decide.` }, TRIP);
}
const route = routeWithChargers(TRIP.route_id);
const c = ctx();
let kind = IN.change_kind === "plan_b" ? "plan_b" : "replan";
let proposal, from = null, to = null;
if (kind === "plan_b") {
  const stops = TRIP.plan.stops;
  const i = Number(IN.stop_number) - 1;
  if (!(i >= 0 && i < stops.length)) return fail(`There is no stop ${IN.stop_number}.`);
  const stop = stops[i];
  const behind = stop.plan_b && stop.plan_b.km <= TRIP.position_km;      // the car already drove past the backup
  if (TRIP.tried_plan_b.includes(stop.charger_id) || !stop.plan_b || behind) {
    TRIP.tried_plan_b.push(stop.charger_id);
    return out({ ok: false, no_backup: true, message: `No usable Plan B for ${stop.name}${behind ? " (the car has already passed it)" : ""}. Call propose_change with change_kind "replan" instead.` }, TRIP);
  }
  TRIP.tried_plan_b.push(stop.charger_id);
  if (stop.status !== "offline") TRIP.avoid.push(stop.charger_id);     // offline ones are excluded anyway
  const ids = remainingStops(TRIP).map(([, s]) => (s.charger_id === stop.charger_id ? stop.plan_b.charger_id : s.charger_id));
  proposal = evaluateItinerary(TRIP.car, route, c.startKm, c.battery, c.clock, ids,
    { cf: c.cf, traffic: WORLD.traffic, exclude: excluded(), waits: WORLD.wait, startName: c.startName });
  from = stop.name; to = stop.plan_b.name;
} else {
  for (const s of TRIP.plan.stops) if (["occupied"].includes(s.status) || (s.reliability && s.reliability.value < RELIABILITY_THRESHOLD)) TRIP.avoid.push(s.charger_id);
  proposal = planStops(TRIP.car, c.battery, route, c.clock, TRIP.mode,
    { startKm: c.startKm, exclude: excluded(), cf: c.cf, traffic: WORLD.traffic, startName: c.startName });
  if (!proposal.ok && !proposal.stops.length) {
    TRIP.status = "handed_back";
    return out({ ok: false, handed_back: true, message: `No workable re-plan from km ${Math.round(c.startKm)} at ${Math.round(c.battery)}%. Hand the trip back to the driver.`, problems: proposal.problems }, TRIP);
  }
}
proposal.mode = TRIP.mode;
proposal.start_km = c.startKm;
TRIP.replan_count += 1;
TRIP.pending = { kind, reason, from, to, proposal };
TRIP.status = "awaiting_approval";
const cur = TRIP.plan;
return out({ ok: true, waiting_for_driver: true, change: kind === "plan_b" ? `switch ${from} -> ${to}` : "re-plan the rest of the trip",
  reason, current: { arrive: hm(cur.arrival_time), arrive_pct: cur.arrival_pct, stops: remainingStops(TRIP).map(([, s]) => `${s.name} (km ${s.km})`) },
  proposed: planBrief(proposal), replans_used: TRIP.replan_count,
  hint: "Explain the change to the driver in plain words (what happened, old vs new arrival) and ask them to reply yes or no. Do not call any more tools until they answer." }, TRIP);
