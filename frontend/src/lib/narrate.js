// Turns the agent's tool calls (returned by the Output filter node) into plain sentences.
import corridor from "./corridor.json";

export const hm = (s) => String(s || "").slice(-5);
const pct = (x) => (x == null ? "?" : `${Math.round(Number(x))}%`);
export const chargerName = (id) => corridor.chargers.find((c) => c.id === id)?.name || id;

// tone: "" normal · "warn" a problem found · "bad" a hard stop · "you" waits for the driver
export function narrateStep({ tool, input = {}, result }) {
  const r = result && typeof result === "object" ? result : {};
  const ok = r.ok !== false;
  switch (tool) {
    case "get_vehicle":
      return ok
        ? { tone: "", title: "Looked up your car", detail: `${r.car}: ${r.usable_kwh} kWh usable${r.usable_range_km_now ? `, about ${Math.round(r.usable_range_km_now)} km before the reserve` : ""}` }
        : { tone: "bad", title: "Couldn't find that car", detail: `"${input.car}" is not in the data. Supported: ${(r.supported_cars || []).join(", ")}` };
    case "get_routes": {
      const rs = r.routes || [];
      const best = [...rs].sort((a, b) => a.est_drive_min - b.est_drive_min)[0];
      return { tone: "", title: `Compared ${rs.length} routes`,
               detail: best ? `Quickest: ${best.name}, ${best.length_km} km, about ${Math.floor(best.est_drive_min / 60)} h ${best.est_drive_min % 60} min` : r.error };
    }
    case "get_traffic_reserve": {
      const segs = r.segments || [];
      const res = [...new Set(segs.map((s) => s.reserve_pct))].sort((a, b) => a - b);
      const unknown = segs.filter((s) => !s.traffic_known).map((s) => `${s.from}–${s.to}`);
      return { tone: "", title: "Checked traffic on the route",
               detail: (res.length ? `Keeps ${res[0]}–${res[res.length - 1]}% in reserve` : r.error || "") +
                       (unknown.length ? `. No traffic data for ${unknown.join(", ")}, so it assumes heavy traffic there` : "") };
    }
    case "plan_stops": {
      if (!ok) return { tone: "bad", title: "Couldn't plan the trip", detail: r.error };
      const stops = r.stops || [];
      return { tone: "", title: stops.length === 1 ? "Planned 1 charging stop, with a Plan B" : `Planned ${stops.length} charging stops, each with a Plan B`,
               detail: `${stops.map((s) => `${s.name} (km ${s.km})`).join(", ") || "no stop needed"}. Arrive ${hm(r.arrival_time)} with ${pct(r.arrival_pct)}` };
    }
    case "check_stop":
      return ok
        ? { tone: "", title: `Checked ${r.name}`, detail: `reported ${r.status ?? "no status"}; reliability ${r.reliability?.value}, night confidence ${r.night_confidence?.value}` }
        : { tone: "warn", title: "Couldn't check that stop", detail: r.error };
    case "run_checks": {
      if (!ok) return { tone: "warn", title: "Couldn't run the checks", detail: r.error };
      const t = r.triggers || [];
      return t.length
        ? { tone: "warn", title: "Found a problem", detail: t.map((x) => x.detail).join("; ") }
        : { tone: "", title: "Re-checked every remaining stop", detail: `no problems; arrive ${r.predicted_arrival?.time || "?"} with ${pct(r.predicted_arrival?.battery_pct)}` };
    }
    case "propose_change":
      if (r.handed_back) return { tone: "bad", title: "Hit the re-plan limit", detail: r.message };
      if (r.no_backup) return { tone: "warn", title: "No Plan B for that stop", detail: r.message };
      if (!ok) return { tone: "warn", title: "Couldn't prepare a change", detail: r.error };
      return { tone: "you", title: "Proposed a change and asked you", detail: `${r.change}: ${r.reason || ""}` };
    default:
      return { tone: "", title: tool, detail: JSON.stringify(input) };
  }
}

export const STATUS_TEXT = {
  undefined: ["Where are you headed?", "Tell the agent your car, battery and departure time in the chat."],
  new: ["Planning", "The agent is working out your trip."],
  planning: ["Planning", "The agent is working out your trip."],
  planned: ["Plan ready", "The agent is checking the plan."],
  ready: ["Your plan is ready", "Start driving with the buttons on the right. After each drive the agent re-checks the plan."],
  needs_attention: ["Something needs attention", "The agent found a problem with the plan. See its message in the chat."],
  awaiting_approval: ["The agent wants to change your plan", "Nothing changes until you say yes. Approve or reject below the chat."],
  driving: ["Driving", "Drive on, or make something go wrong to see the agent react."],
  arrived: ["You've arrived in Mangaluru", "Trip complete."],
  handed_back: ["The agent handed the trip back to you", "It used all 5 re-plans. You decide from here."],
};
