// TOOL run_checks() — the agent's reflection step. Re-checks every remaining stop from where the car is now
// and returns "triggers" (problems) with a suggested action. The agent must not finish while triggers remain.
if (!TRIP.plan) return fail("There is no plan yet. Call plan_stops first.");
const route = routeWithChargers(TRIP.route_id);
const rem = remainingStops(TRIP);
const c = ctx();
const triggers = [];
for (const [, s] of rem) {
  const charger = route.chargers.find((x) => x.id === s.charger_id);
  const st = chargerStatus(WORLD, charger);
  Object.assign(s, { status: st.status, wait_min_reported: st.wait_min,
    reliability: scoreReliability(charger, st.status, charger.reviews), night_confidence: scoreNightConfidence(charger, s.arrival_time) });
}
const pred = evaluateItinerary(TRIP.car, route, c.startKm, c.battery, c.clock, rem.map(([, s]) => s.charger_id),
  { cf: c.cf, traffic: WORLD.traffic, exclude: excluded(), waits: WORLD.wait, startName: c.startName });
const predById = Object.fromEntries(pred.stops.map((p) => [p.charger_id, p]));
for (const [i, s] of rem) {
  const p = predById[s.charger_id];
  if (p) s.predicted = { arrival_time: p.arrival_time, arrival_pct: p.arrival_pct, target_pct: p.target_pct, charge_min: p.charge_min };
  const base = { stop_number: i + 1, charger_id: s.charger_id };
  if (s.status === "offline") { triggers.push({ type: "charger_offline", ...base, detail: `${s.name} reported offline`, suggested_action: "propose_change plan_b" }); continue; }
  const wait = s.wait_min_reported || 0;
  if (s.status === "occupied" && wait >= OCCUPIED_WAIT_MIN) { triggers.push({ type: "charger_occupied", ...base, detail: `${s.name} occupied, about ${wait} min wait`, suggested_action: "propose_change plan_b" }); continue; }
  if (s.reliability.value < RELIABILITY_THRESHOLD) { triggers.push({ type: "low_score", ...base, detail: `reliability ${s.reliability.value} is below ${RELIABILITY_THRESHOLD}`, reasons: s.reliability.reasons, suggested_action: "propose_change plan_b" }); continue; }
  if (p && toMin(p.arrival_time) - toMin(s.arrival_time) > ARRIVAL_SHIFT_MIN) triggers.push({ type: "arrival_shifted", ...base, detail: `arrival now ${hm(p.arrival_time)} instead of ${hm(s.arrival_time)}`, suggested_action: "propose_change replan" });
}
for (const prob of pred.problems) {
  const detail = prob.type === "reserve_breached" ? `arrival at ${prob.at} predicted at ${prob.arrival_pct}%, below the ${prob.reserve_pct}% reserve`
    : prob.type === "hop_too_long" ? `leaving ${prob.from} needs ${prob.needed_pct}% charge, above the 95% cap`
    : `${prob.at} is closed at the predicted arrival time`;
  triggers.push({ type: prob.type === "closed_on_arrival" ? "closed_on_arrival" : "reserve_breached", detail, suggested_action: "propose_change replan" });
}
if (!triggers.length) {
  for (const [i, s] of rem) if (s.status == null && s.reliability.unknowns.length >= 3)
    triggers.push({ type: "low_confidence", stop_number: i + 1, detail: `too little is known about ${s.name}: ${s.reliability.unknowns.join(", ")}`, suggested_action: "ask the driver" });
}
TRIP.status = triggers.length ? "needs_attention" : (TRIP.position_km > 0 ? "driving" : "ready");
return out({ ok: true, car_now: { km: c.startKm, battery_pct: c.battery, clock: hm(c.clock) }, triggers,
             remaining_stops: rem.map(([i, s]) => stopBrief(i, s)),
             predicted_arrival: { time: hm(pred.arrival_time), battery_pct: pred.arrival_pct },
             replans_used: TRIP.replan_count, replans_left: MAX_REPLANS - TRIP.replan_count,
             hint: triggers.length ? "Handle the first trigger using its suggested_action." : "No problems. Give the driver a short summary with reasons for any score you mention." }, TRIP);
