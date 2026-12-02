// TOOL get_routes(depart_time) — route options with length and estimated drive time.
if (!validTime(IN.depart_time)) return fail("depart_time must look like 2026-12-05T06:00");
const routes = DATA.routes.map((r) => {
  const trav = traverse({ usable_kwh: 1, consumption_wh_per_km: 1 }, r, 0, routeLength(r), toMin(IN.depart_time), 1, WORLD.traffic);
  return { route_id: r.id, name: r.name, length_km: routeLength(r), est_drive_min: Math.round(trav.minutes),
           traffic_unknown_segments: r.segments.filter((s) => s.traffic?.base === "unknown" && !(s.id in WORLD.traffic)).map((s) => s.id) };
});
return out({ ok: true, routes, hint: "Pick the route with the shortest est_drive_min unless a result gives a reason not to." });
