// TOOL apply_change() — called ONLY by the approval gate after the driver typed "yes". Never by the AI.
if (!TRIP.pending) return fail("There is no pending change to apply.");
const p = TRIP.pending;
TRIP.plan = p.proposal;
TRIP.pending = null;
TRIP.status = "planned";
return out({ ok: true, applied: p.kind, from: p.from, to: p.to, arrival_time: hm(TRIP.plan.arrival_time),
             arrival_pct: TRIP.plan.arrival_pct }, TRIP);
