// ============================================================================
// INPUTS — what this node can see from earlier nodes in "DynAmic — Tools".
// ============================================================================
const IN = $('When Executed by Another Workflow').first().json;           // tool name + arguments
const tripRow0 = $('Get trip').all().map((i) => i.json).find((r) => r && r.session_id);
const TRIP = loadTrip(tripRow0, IN.session_id);                            // this chat's saved trip
const WORLD = worldFrom($('Get road events').all().map((i) => i.json).filter((r) => r && r.kind));

// Every tool returns { result, save }. "result" goes back to the AI agent;
// "save" (if not null) is written to the "trips" Data Table by the next nodes.
function out(result, save = null) {
  return [{ json: { result, save: save ? tripRow(save) : null } }];
}
const fail = (error, extra = {}) => out({ ok: false, error, ...extra });
const validTime = (s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || ""));
// Where the car is now: the start of the trip, or wherever the drive simulator moved it.
const ctx = () => ({ startKm: TRIP.position_km, battery: TRIP.battery_pct, clock: TRIP.clock, cf: TRIP.consumption_factor,
                     startName: TRIP.position_km > 0 ? `current position (km ${Math.round(TRIP.position_km)})` : undefined });
const excluded = () => [...new Set([...Object.keys(WORLD.status).filter((id) => WORLD.status[id] === "offline"),
                                    ...TRIP.avoid, ...TRIP.completed])];
