// TOOL plan_stops(route_id, battery_pct, depart_time, mode) — the core planner picks charging stops
// and a Plan B for each. This starts a fresh trip in the "trips" table.
if (!TRIP.car) return fail("The car is not known yet. Call get_vehicle first, or ask the driver.");
const route = routeWithChargers(IN.route_id);
if (!route) return fail(`Unknown route '${IN.route_id}'. Use a route_id from get_routes.`);
const battery = Number(IN.battery_pct);
if (!(battery > 0 && battery <= 100)) return fail("battery_pct must be between 1 and 100. Ask the driver for the current charge.");
if (!validTime(IN.depart_time)) return fail("depart_time must look like 2026-12-05T06:00");
const mode = IN.mode === "comfort" ? "comfort" : "fastest";
const plan = planStops(TRIP.car, battery, route, IN.depart_time, mode, { traffic: WORLD.traffic,
  exclude: Object.keys(WORLD.status).filter((id) => WORLD.status[id] === "offline") });
if (!plan.ok && !plan.stops.length) return fail("No feasible plan on this route.", { problems: plan.problems });
Object.assign(TRIP, { route_id: route.id, mode, plan, pending: null, completed: [], avoid: [], tried_plan_b: [],
  replan_count: 0, position_km: 0, battery_pct: battery, clock: IN.depart_time, consumption_factor: 1, status: "planned" });
return out({ ok: true, ...planBrief(plan),
             hint: "Next: call check_stop for every stop, then run_checks. Do not compute any numbers yourself." }, TRIP);
