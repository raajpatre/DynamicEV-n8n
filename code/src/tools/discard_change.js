// TOOL discard_change() — called ONLY by the approval gate after the driver typed "no".
if (!TRIP.pending) return fail("There is no pending change to discard.");
const p = TRIP.pending;
TRIP.pending = null;
TRIP.status = "needs_attention";
return out({ ok: true, rejected: p.kind, from: p.from, to: p.to,
             next: p.kind === "plan_b" ? "Offer a full re-plan instead (propose_change replan)." : "Ask the driver how they want to continue." }, TRIP);
