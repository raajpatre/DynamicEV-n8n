// TOOL check_stop(stop_number) — live status, reliability score and night-confidence score for one stop.
const stops = TRIP.plan?.stops || [];
const i = Number(IN.stop_number) - 1;
if (!(i >= 0 && i < stops.length)) return fail(`There is no stop ${IN.stop_number}. The plan has ${stops.length} stop(s).`);
const s = stops[i];
const charger = routeWithChargers(TRIP.route_id).chargers.find((c) => c.id === s.charger_id);
const st = chargerStatus(WORLD, charger);
s.status = st.status;
s.wait_min_reported = st.wait_min;
s.reliability = scoreReliability(charger, st.status, charger.reviews);
s.night_confidence = scoreNightConfidence(charger, s.arrival_time);
const unknown_fields = [...(st.status ? [] : ["status"]), ...(charger.place ? [] : ["place"]), ...(charger.reviews ? [] : ["reviews"])];
return out({ ok: true, stop_number: i + 1, name: s.name, status: s.status, unknown_fields,
             reliability: s.reliability, night_confidence: s.night_confidence }, TRIP);
