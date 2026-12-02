// Workflow "DynAmic — Web API", node "Trip state". Answers GET /webhook/dynamic/trip?sessionId=...
// Turns the Data Table rows (JSON stored as text) back into objects for the React app.
const sessionId = ($('Trip webhook').first().json.query || {}).sessionId || "";
const row = $('Get trip (API)').all().map((i) => i.json).find((r) => r && r.session_id);
const events = $('Get road events (API)').all().map((i) => i.json).filter((r) => r && r.kind);
const parse = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch (e) { return fallback; } };
if (!row) return [{ json: { found: false, sessionId } }];
return [{ json: {
  found: true, sessionId: row.session_id, status: row.status, route_id: row.route_id, mode: row.mode,
  car: parse(row.car, null), plan: parse(row.plan, null), pending: parse(row.pending, null),
  completed: parse(row.completed, []), replan_count: Number(row.replan_count || 0),
  position_km: Number(row.position_km || 0), battery_pct: Number(row.battery_pct || 0), clock: row.clock,
  consumption_factor: Number(row.consumption_factor || 1), updatedAt: row.updatedAt,
  events: events.map((e) => ({ kind: e.kind, target: e.target, value: e.value, wait_min: Number(e.wait_min || 0) })),
} }];
