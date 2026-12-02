// TOOL get_vehicle(car) — look up the car's battery and consumption. Never guesses.
const car = findCar(IN.car);
if (!car) {
  return fail(`No data for '${IN.car}'.`, {
    hint: "Do not guess specs. Ask the driver which supported car they drive: Tata Nexon EV (Long Range) or Mahindra BE 6 (79 kWh).",
  });
}
TRIP.car = car;
TRIP.status = "planning";
const result = { ok: true, car: car.name, usable_kwh: car.usable_kwh, consumption_wh_per_km: car.consumption_wh_per_km,
                 max_dc_kw: car.max_dc_kw };
if (Number(IN.battery_pct) > 0) result.usable_range_km_now = usableRange(car, Number(IN.battery_pct), 15);
return out(result, TRIP);
