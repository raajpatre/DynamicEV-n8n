// ============================================================================
// DynAmic CORE — range, reserve, charging, scores and the stop planner.
// A line-by-line port of dynamic/core/*.py from the Python app.
// n8n Code nodes cannot share functions, so this block is pasted at the top of
// every tool node (the build script does it for you: see code/n8n/).
// ============================================================================

const RESERVE_BY_TRAFFIC = { low: 15, moderate: 20, heavy: 25 };
const UNKNOWN_TRAFFIC_RESERVE = 25;           // be conservative when traffic is not known
const SPEED_FACTOR = { low: 1.0, moderate: 0.8, heavy: 0.6, unknown: 0.85 };
const TRAFFIC_RANK = { low: 0, moderate: 1, heavy: 2, unknown: 3 };
const RELIABILITY_THRESHOLD = 50;
const DEFAULT_TARGET_CAP = 80, MAX_TARGET = 95, BUFFER_PCT = 5;
const MAX_REPLANS = 5, ARRIVAL_SHIFT_MIN = 20, OCCUPIED_WAIT_MIN = 20;

// ---------------------------------------------------------------- time
// Times are local wall-clock strings "YYYY-MM-DDTHH:MM". We do the maths in
// UTC so the server's time zone never shifts anything.
function toMin(s) {
  const [d, t] = String(s).split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = (t || "00:00").split(":").map(Number);
  return Date.UTC(y, mo - 1, da, h, mi) / 60000;
}
function fmt(min) {
  const x = new Date(Math.floor(min + 1e-7) * 60000);   // like Python strftime: seconds are dropped
  const p = (n) => String(n).padStart(2, "0");
  return `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())}T${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`;
}
const hourOf = (min) => new Date(Math.floor(min + 1e-7) * 60000).getUTCHours();
const hm = (s) => String(s || "").slice(-5);
const r1 = (x) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- energy
function usableRange(car, batteryPct, reservePct, cf = 1) {
  const usable = Math.max(0, batteryPct - reservePct);
  return r1((usable / 100) * car.usable_kwh * 1000 / (car.consumption_wh_per_km * cf));
}
function reserveFor(level) {
  return level in RESERVE_BY_TRAFFIC
    ? { reserve_pct: RESERVE_BY_TRAFFIC[level], traffic_known: true }
    : { reserve_pct: UNKNOWN_TRAFFIC_RESERVE, traffic_known: false };
}
function trafficLevel(seg, whenMin, overrides) {
  if (overrides && seg.id in overrides) return overrides[seg.id];
  const t = seg.traffic || {};
  const d = new Date(whenMin * 60000);
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  for (const [a, b] of t.peak || []) if (a <= hour && hour < b) return t.peak_level || t.base || "unknown";
  return t.base || "unknown";
}
const routeLength = (route) => route.segments[route.segments.length - 1].to_km;

function traverse(car, route, startKm, endKm, startMin, cf = 1, overrides = {}) {
  let pct = 0, minutes = 0, worst = "low", clock = startMin;
  const segments = [];
  for (const seg of route.segments) {
    const a = Math.max(startKm, seg.from_km), b = Math.min(endKm, seg.to_km);
    if (b <= a) continue;
    const dist = b - a;
    const level = trafficLevel(seg, clock, overrides);
    if (TRAFFIC_RANK[level] > TRAFFIC_RANK[worst]) worst = level;
    const segMin = dist / (seg.speed_kmph * SPEED_FACTOR[level]) * 60;
    const trafficEnergy = level === "heavy" ? 1.05 : 1.0;   // stop-start costs a little extra
    const wh = dist * car.consumption_wh_per_km * seg.terrain_factor * trafficEnergy * cf;
    pct += wh / 1000 / car.usable_kwh * 100;
    minutes += segMin;
    clock += segMin;
    segments.push({ id: seg.id, traffic_level: level });
  }
  return { energy_pct: pct, minutes, arrival: startMin + minutes, worst_traffic: worst, segments };
}
function chargeMinutes(car, charger, fromPct, toPct) {
  if (toPct <= fromPct) return 0;
  const power = Math.min(car.max_dc_kw, charger.power_kw);
  const below = Math.max(0, Math.min(toPct, 80) - fromPct);
  const above = Math.max(0, toPct - Math.max(fromPct, 80));
  return below / 100 * car.usable_kwh / (power * 0.85) * 60 + above / 100 * car.usable_kwh / (power * 0.40) * 60;
}
function isOpen(charger, whenMin) {
  const hours = charger.hours || "24h";
  if (hours === "24h") return true;
  const h = hourOf(whenMin);
  return hours[0] <= h && h < hours[1];
}

// ---------------------------------------------------------------- scores
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
function scoreReliability(charger, status, reviews) {
  const reasons = [], unknowns = [];
  let value = 70;
  if (status === "offline") return { value: 0, reasons: ["charger reported offline"], unknowns: [] };
  if (status === "available") { value += 15; reasons.push("reported available"); }
  else if (status === "occupied") { value -= 10; reasons.push("reported occupied, expect a wait"); }
  else { value -= 10; unknowns.push("live status"); reasons.push("no live status reported"); }
  if (!reviews) { unknowns.push("reviews"); reasons.push("no reviews to judge by"); }
  else {
    const { rating, count = 0, recent_failures: fails = 0 } = reviews;
    if (rating == null) unknowns.push("rating");
    else { value += (rating - 3.5) * 12; reasons.push(`rated ${rating}/5 from ${count} reviews`); }
    if (count < 10) { value -= 5; unknowns.push("review volume (fewer than 10 reviews)"); }
    if (fails) { value -= fails * 8; reasons.push(`${fails} failure report(s) in the last 30 days`); }
  }
  if (charger.power_kw != null && charger.power_kw < 30) { value -= 5; reasons.push(`slow charger (${charger.power_kw} kW)`); }
  return { value: clamp(value), reasons: reasons.length ? reasons : ["baseline estimate"], unknowns };
}
function scoreNightConfidence(charger, arrivalTime) {
  const when = toMin(arrivalTime), h = hourOf(when), t = hm(arrivalTime);
  if (h >= 6 && h < 18) return { value: 90, reasons: [`daylight arrival (${t})`], unknowns: [] };
  let value = 40;
  const reasons = [`arrival after dark (${t})`], unknowns = [];
  const amen = charger.place;
  if (!amen) return { value: 30, reasons: [...reasons, "no information about the site"], unknowns: ["lighting", "staffing", "food"] };
  for (const [key, pts, yes, no] of [["lit", 15, "site is lit", "site is not lit"],
    ["staffed", 15, "staffed at night", "not staffed"], ["food_late", 10, "food open late", "no late food"]]) {
    if (!(key in amen)) unknowns.push(key);
    else if (amen[key]) { value += pts; reasons.push(yes); }
    else reasons.push(no);
  }
  if (amen.remote) { value -= 15; reasons.push("remote location"); }
  if (charger.hours && !isOpen(charger, when)) { value -= 30; reasons.push("closed at arrival time"); }
  return { value: clamp(value), reasons, unknowns };
}

// ---------------------------------------------------------------- planner
const ceil5 = (x) => Math.ceil(x / 5) * 5;
function comfortRank(ch) {
  const p = ch.place || {};
  const amenity = ["lit", "food_late", "staffed"].filter((k) => p[k]).length - (p.remote ? 1 : 0);
  return amenity * 2 + ((ch.reviews || {}).rating ?? 3) + ch.power_kw / 60;
}
function hop(car, route, aKm, bKm, t, soc, cf, tov) {
  const trav = traverse(car, route, aKm, bKm, t, cf, tov);
  return [trav, soc - trav.energy_pct, reserveFor(trav.worst_traffic)];
}
function chooseBackup(car, route, prevKm, prevSoc, prevTime, primary, taken, exclude, destKm, cf, tov, nextKm) {
  let best = null;
  for (const c of route.chargers) {
    if (c.id === primary.id || taken.has(c.id) || exclude.has(c.id)) continue;
    if (!(prevKm < c.km && c.km < destKm)) continue;
    const [trav, arr, res] = hop(car, route, prevKm, c.km, prevTime, prevSoc, cf, tov);
    if (arr < res.reserve_pct || !isOpen(c, trav.arrival)) continue;
    if (nextKm != null && nextKm > c.km) {      // the backup must still reach the next point
      const on = traverse(car, route, c.km, nextKm, trav.arrival, cf, tov);
      if (on.energy_pct + reserveFor(on.worst_traffic).reserve_pct > MAX_TARGET) continue;
    }
    const dist = Math.abs(c.km - primary.km);
    if (!best || dist < best.dist || (dist === best.dist && c.km < best.c.km)) best = { dist, c, arr, trav };
  }
  if (!best) return null;
  return { charger_id: best.c.id, name: best.c.name, km: best.c.km, arrival_pct: r1(best.arr),
           arrival_time: fmt(best.trav.arrival), km_from_primary: r1(best.c.km - primary.km) };
}

// Simulate a given list of charging stops and fill in every number.
function evaluateItinerary(car, route, startKm, batteryPct, startTime, chargerIds, o = {}) {
  const cf = o.cf ?? 1, tov = o.traffic ?? {}, exclude = new Set(o.exclude || []), waits = o.waits || {};
  const byId = Object.fromEntries(route.chargers.map((c) => [c.id, c]));
  const destKm = routeLength(route);
  const points = chargerIds.map((id) => byId[id]);
  let t = toMin(startTime), soc = Number(batteryPct), pos = Number(startKm);
  let posName = o.startName || (startKm === 0 ? route.segments[0].from : `km ${Math.round(startKm)}`);
  const stops = [], legs = [], problems = [];
  let totalDrive = 0, totalCharge = 0;
  for (let i = 0; i <= points.length; i++) {
    const ch = points[i];
    const toKm = ch ? ch.km : destKm, toName = ch ? ch.name : route.segments[route.segments.length - 1].to;
    const [trav, arr, res] = hop(car, route, pos, toKm, t, soc, cf, tov);
    legs.push({ from: posName, to: toName, from_km: r1(pos), to_km: toKm, distance_km: r1(toKm - pos),
                drive_min: Math.round(trav.minutes), traffic_level: trav.worst_traffic, reserve_pct: res.reserve_pct,
                traffic_known: res.traffic_known, departure_pct: r1(soc), arrival_pct: r1(arr) });
    totalDrive += trav.minutes;
    if (arr < res.reserve_pct) problems.push({ type: "reserve_breached", at: toName, km: toKm, arrival_pct: r1(arr), reserve_pct: res.reserve_pct });
    if (!ch) {
      return { ok: problems.length === 0, route_id: route.id, route_name: route.name, start_km: startKm, stops, legs,
               arrival_time: fmt(trav.arrival), arrival_pct: r1(arr), total_drive_min: Math.round(totalDrive),
               total_charge_min: Math.round(totalCharge), problems };
    }
    const arrivalTime = trav.arrival;
    if (!isOpen(ch, arrivalTime)) problems.push({ type: "closed_on_arrival", at: ch.name, km: ch.km });
    const wait = Number(waits[ch.id] || 0);
    const nextKm = i + 1 >= points.length ? destKm : points[i + 1].km;
    const nxt = traverse(car, route, ch.km, nextKm, arrivalTime + wait + 30, cf, tov);
    const need = nxt.energy_pct + reserveFor(nxt.worst_traffic).reserve_pct + BUFFER_PCT;
    let target = Math.max(ceil5(need), ceil5(arr + 5));
    if (target > MAX_TARGET) { problems.push({ type: "hop_too_long", from: ch.name, needed_pct: r1(need) }); target = MAX_TARGET; }
    const cmin = chargeMinutes(car, ch, Math.max(arr, 0), target);
    const depart = arrivalTime + wait + cmin;
    const backup = chooseBackup(car, route, pos, soc, t, ch, new Set(chargerIds), exclude, destKm, cf, tov, nextKm);
    stops.push({ charger_id: ch.id, name: ch.name, town: ch.town, km: ch.km, power_kw: ch.power_kw,
                 arrival_time: fmt(arrivalTime), arrival_pct: r1(arr), target_pct: target, wait_min: Math.round(wait),
                 charge_min: Math.round(cmin), depart_time: fmt(depart), plan_b: backup, above_80: target > DEFAULT_TARGET_CAP });
    totalCharge += cmin + wait;
    soc = target; t = depart; pos = ch.km; posName = ch.name;
  }
}

// Pick charging stops greedily ("fastest": go as far as the reserve allows;
// "comfort": prefer better-equipped stops in the last 60 km of reach), then evaluate.
function planStops(car, batteryPct, route, departTime, mode = "fastest", o = {}) {
  const cf = o.cf ?? 1, tov = o.traffic ?? {}, exclude = new Set(o.exclude || []), startKm = o.startKm ?? 0;
  const destKm = routeLength(route);
  const chargers = [...route.chargers].sort((a, b) => a.km - b.km);
  let pos = startKm, soc = Number(batteryPct), t = toMin(departTime);
  let chosen = [];
  for (let n = 0; n < 10; n++) {
    const [, arrEnd, resEnd] = hop(car, route, pos, destKm, t, soc, cf, tov);
    if (arrEnd >= resEnd.reserve_pct) break;
    const reachable = [];
    for (const c of chargers) {
      if (exclude.has(c.id) || chosen.includes(c.id) || !(pos < c.km && c.km < destKm)) continue;
      const [trav, a, r] = hop(car, route, pos, c.km, t, soc, cf, tov);
      if (a >= r.reserve_pct && isOpen(c, trav.arrival)) reachable.push([c, a, trav]);
    }
    if (!reachable.length) {
      return { ok: false, route_id: route.id, stops: [], legs: [],
               problems: [{ type: "no_reachable_charger", from_km: pos, battery_pct: r1(soc) }] };
    }
    const farthest = Math.max(...reachable.map((r) => r[0].km));
    let pick;
    if (mode === "comfort") {
      const pool = reachable.filter((r) => r[0].km >= farthest - 60);
      pick = pool.reduce((b, r) => (comfortRank(r[0]) > comfortRank(b[0]) ||
        (comfortRank(r[0]) === comfortRank(b[0]) && r[0].km > b[0].km) ? r : b));
    } else pick = reachable.reduce((b, r) => (r[0].km > b[0].km ? r : b));
    const [c, a, trav] = pick;
    chosen.push(c.id);
    pos = c.km; soc = DEFAULT_TARGET_CAP; t = trav.arrival + chargeMinutes(car, c, a, DEFAULT_TARGET_CAP);
  }
  const ev = (ids) => evaluateItinerary(car, route, startKm, batteryPct, departTime, ids,
    { cf, traffic: tov, exclude: [...exclude], startName: o.startName });
  let result = ev(chosen);
  // drop stops that turn out unnecessary when an earlier stop charges a bit higher (max 90%)
  let i = 0;
  while (i < chosen.length && chosen.length > 1) {
    const trial = [...chosen.slice(0, i), ...chosen.slice(i + 1)];
    const alt = ev(trial);
    if (alt.ok && alt.stops.every((s) => s.target_pct <= 90)) { chosen = trial; result = alt; } else i++;
  }
  result.mode = mode;
  return result;
}

// ---------------------------------------------------------------- data access
// Car lookup is forgiving about how people write the name ("Tata Nexon", "nexon ev long range", "BE6"),
// but it only ever matches the two cars in the data: anything else is unknown, never guessed.
const CAR_KEYWORDS = { nexon_ev_lr: ["nexon"], mahindra_be6_79: ["be6", "be 6"] };
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
function findCar(name) {
  const key = norm(name);
  if (!key) return null;
  const exact = DATA.cars.find((c) => [c.id, c.name, ...c.aliases].map(norm).includes(key));
  if (exact) return exact;
  const hits = DATA.cars.filter((c) => (CAR_KEYWORDS[c.id] || []).some((k) => ` ${key} `.includes(` ${k} `) ||
                                                                       key.replace(/ /g, "").includes(k.replace(/ /g, ""))));
  return hits.length === 1 ? hits[0] : null;
}
const SUPPORTED_CARS = () => DATA.cars.map((c) => c.name);
function routeWithChargers(routeId) {
  const r = DATA.routes.find((x) => x.id === routeId);
  if (!r) return null;
  const chargers = DATA.chargers.filter((c) => routeId in c.route_km)
    .map((c) => { const { route_km, ...rest } = c; return { ...rest, km: route_km[routeId] }; })
    .sort((a, b) => a.km - b.km);
  return { ...r, length_km: routeLength(r), chargers };
}
// Road events written by the drive simulator (Data Table "road_events").
function worldFrom(eventRows) {
  const w = { status: {}, wait: {}, traffic: {} };
  for (const e of eventRows) {
    if (e.kind === "charger") { w.status[e.target] = e.value; if (e.wait_min) w.wait[e.target] = Number(e.wait_min); }
    if (e.kind === "traffic") w.traffic[e.target] = e.value;
  }
  return w;
}
function chargerStatus(world, charger) {
  const s = world.status[charger.id] ?? charger.default_status ?? "unknown";
  return { status: s === "unknown" ? null : s, wait_min: world.wait[charger.id] ?? (s === "unknown" ? null : 0) };
}

// ---------------------------------------------------------------- trip record
// One row per chat session in the Data Table "trips". JSON fields are stored as text.
const JSON_FIELDS = ["car", "plan", "pending", "completed", "avoid", "tried_plan_b"];
const LIST_FIELDS = ["completed", "avoid", "tried_plan_b"];
function loadTrip(row, sessionId) {
  const t = { session_id: sessionId, car: null, plan: null, pending: null, completed: [], avoid: [], tried_plan_b: [],
              route_id: "",
              mode: "fastest", replan_count: 0, position_km: 0, battery_pct: 0, clock: "",
              consumption_factor: 1, status: "new", ...(row || {}) };
  for (const k of JSON_FIELDS) if (typeof t[k] === "string") t[k] = t[k] ? JSON.parse(t[k]) : (LIST_FIELDS.includes(k) ? [] : null);
  for (const k of ["replan_count", "position_km", "battery_pct", "consumption_factor"]) t[k] = Number(t[k] || 0);
  if (!t.consumption_factor) t.consumption_factor = 1;
  return t;
}
function tripRow(t) {
  const row = {};
  for (const k of ["session_id", "route_id", "mode", "replan_count", "position_km", "battery_pct", "clock",
                   "consumption_factor", "status"]) row[k] = t[k];
  for (const k of JSON_FIELDS) row[k] = t[k] == null ? "" : JSON.stringify(t[k]);
  row.session_id = t.session_id;
  return row;
}
const remainingStops = (t) => (t.plan?.stops || [])
  .map((s, i) => [i, s]).filter(([, s]) => s.km >= t.position_km - 1e-6 && !t.completed.includes(s.charger_id));
function stopBrief(i, s) {
  return { stop_number: i + 1, name: s.name, km: s.km, arrive: hm(s.arrival_time), arrive_pct: s.arrival_pct,
           charge_to_pct: s.target_pct, charge_min: s.charge_min, plan_b: s.plan_b?.name || null,
           status: s.status, reliability: s.reliability, night_confidence: s.night_confidence };
}
function planBrief(p) {
  return { route_id: p.route_id, arrival_time: p.arrival_time, arrival_pct: p.arrival_pct,
           problems: p.problems || [], stops: (p.stops || []).map((s, i) => stopBrief(i, s)) };
}
