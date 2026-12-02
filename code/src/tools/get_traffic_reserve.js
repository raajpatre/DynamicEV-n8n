// TOOL get_traffic_reserve(route_id, depart_time) — traffic per road segment and the battery reserve kept for it.
const route = routeWithChargers(IN.route_id);
if (!route) return fail(`Unknown route '${IN.route_id}'. Use a route_id from get_routes.`);
if (!validTime(IN.depart_time)) return fail("depart_time must look like 2026-12-05T06:00");
const trav = traverse(TRIP.car || { usable_kwh: 1, consumption_wh_per_km: 1 }, route, 0, route.length_km,
                      toMin(IN.depart_time), 1, WORLD.traffic);
const segments = trav.segments.map((info, i) => {
  const seg = route.segments[i];
  return { segment: seg.id, from: seg.from, to: seg.to, traffic_level: info.traffic_level, ...reserveFor(info.traffic_level) };
});
return out({ ok: true, route_id: route.id, segments });
