import { useState } from "react";
import corridor from "../lib/corridor.json";
import { hm } from "../lib/narrate.js";

function Score({ title, s }) {
  if (!s) return <div className="score"><div className="lab">{title}<span>not checked yet</span></div></div>;
  const col = s.value >= 70 ? "var(--ok)" : s.value >= 50 ? "var(--alert)" : "var(--stop)";
  return (
    <div className="score">
      <div className="lab">{title}<span><b>{s.value}</b>/100</span></div>
      <div className="bar"><i style={{ width: `${s.value}%`, background: col }} /></div>
      <div className="why">Because {s.reasons.join("; ")}</div>
      {s.unknowns?.length > 0 && <div className="unk">Unknown: {s.unknowns.join(", ")}</div>}
    </div>
  );
}

export function Stops({ trip }) {
  const stops = trip?.plan?.stops || [];
  const done = new Set(trip?.completed || []);
  if (!trip?.plan) return null;
  return (
    <section aria-label="Charging stops">
      <h3>Charging stops</h3>
      {!stops.length && <div className="card">No charging stop needed: Mangaluru is reachable above the reserve.</div>}
      {stops.map((s, i) => (
        <div key={`${s.charger_id}-${trip.replan_count}`} className={`ms ${done.has(s.charger_id) ? "done" : ""}`} style={{ animationDelay: `${i * 90}ms` }}>
          <div className="stone"><div className="cap">{done.has(s.charger_id) ? "✓" : `Stop ${i + 1}`}</div><div className="kmv">{s.km}<small>km</small></div></div>
          <div>
            <div className="title">{s.name}{done.has(s.charger_id) ? " · charged" : ""}</div>
            <div className="sub">{s.town} · {s.power_kw} kW{s.status ? ` · reported ${s.status}` : ""}</div>
            <div className="line">Arrive <b>{hm(s.arrival_time)}</b> with <b>{Math.round(s.arrival_pct)}%</b>, charge to <b>{s.target_pct}%</b> in <b>{s.charge_min} min</b></div>
            <div className="sub">{s.plan_b ? <>Plan B if this one fails: <b>{s.plan_b.name}</b> at km {s.plan_b.km}</> : "No Plan B within reach"}</div>
            <div className="scores">
              <Score title="Reliability" s={s.reliability} />
              <Score title="Night confidence" s={s.night_confidence} />
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}

export function OnTheRoad({ trip }) {
  if (!trip?.plan) return null;
  const b = trip.battery_pct ?? 0;
  const col = b >= 40 ? "var(--ok)" : b >= 20 ? "var(--alert)" : "var(--stop)";
  return (
    <section aria-label="Car now">
      <div className="facts">
        <div className="fact"><div className="v" key={Math.round(trip.position_km || 0)}>km {Math.round(trip.position_km || 0)}</div><div className="l">Position</div></div>
        <div className="fact"><div className="v" key={trip.clock}>{hm(trip.clock)}</div><div className="l">Clock</div></div>
        <div className="fact"><div className="v" key={trip.plan.arrival_time}>{hm(trip.plan.arrival_time)}</div><div className="l">Planned arrival ({Math.round(trip.plan.arrival_pct)}%)</div></div>
        <div className="fact"><div className="v" key={trip.replan_count}>{trip.replan_count} of 5</div><div className="l">Re-plans used</div></div>
      </div>
      <div className="score">
        <div className="lab">Battery<span><b>{Math.round(b)}%</b></span></div>
        <div className="gauge"><i style={{ width: `${Math.max(0, Math.min(100, b))}%`, background: col }} /><b style={{ left: "15%" }} /></div>
        <div className="fine">Red line: the 15% minimum reserve (20–25% in heavier traffic).</div>
      </div>
    </section>
  );
}

const EVENTS = ["Charger goes offline", "Charger has a queue", "Charger back online", "Heavy traffic on a road section",
                "Consumption up 30% (AC, headwind)", "Delay (accident, roadworks)"];
const SECTIONS = ["Sakleshpur to Gundya (ghat)", "Gundya to Uppinangady", "Uppinangady to BC Road", "BC Road to Mangaluru", "Bengaluru to Nelamangala"];

export function DriveControls({ trip, busy, onDrive, autoUpdate, setAutoUpdate }) {
  const routeId = trip?.route_id || "nh75_shiradi";
  const chargers = corridor.chargers.filter((c) => routeId in c.route_km).sort((a, b) => a.route_km[routeId] - b.route_km[routeId]);
  const next = (trip?.plan?.stops || []).find((s) => s.km > (trip?.position_km || 0) && !(trip?.completed || []).includes(s.charger_id));
  const [event, setEvent] = useState(EVENTS[0]);
  const [charger, setCharger] = useState("");
  const [queue, setQueue] = useState(35);
  const [section, setSection] = useState(SECTIONS[0]);
  const [delay, setDelay] = useState(45);
  if (!trip?.plan) return null;
  const pos = trip.position_km || 0;
  const arrived = trip.status === "arrived" || pos >= 352;
  const chosenCharger = charger || next?.name || chargers[0].name;
  const go = (km, ev) => onDrive({ driveToKm: km, ...(ev || {}) });
  return (
    <section className="drive" aria-label="Drive simulator">
      <h3>Drive simulator</h3>
      <div className="row">
        <button className="primary" disabled={busy || arrived} onClick={() => go(pos + 20)}>Drive 20 km</button>
        <button disabled={busy || arrived || !next} onClick={() => go(next.km - 5)}>
          {next ? `Drive to just before ${next.name.split(" ")[0]}` : "No stop ahead"}
        </button>
        <button disabled={busy || arrived} onClick={() => go(400)}>Drive to Mangaluru</button>
      </div>
      <details>
        <summary>Make something go wrong</summary>
        <div className="evgrid">
          <label>What happens
            <select value={event} onChange={(e) => setEvent(e.target.value)}>{EVENTS.map((x) => <option key={x}>{x}</option>)}</select>
          </label>
          {event.startsWith("Charger") && (
            <label>Charger
              <select value={chosenCharger} onChange={(e) => setCharger(e.target.value)}>
                {chargers.map((c) => <option key={c.id} value={c.name}>{c.name} (km {c.route_km[routeId]})</option>)}
              </select>
            </label>
          )}
          {event === "Charger has a queue" && <label>Queue (min)<input type="number" value={queue} onChange={(e) => setQueue(e.target.value)} /></label>}
          {event.startsWith("Heavy traffic") && (
            <label>Road section<select value={section} onChange={(e) => setSection(e.target.value)}>{SECTIONS.map((x) => <option key={x}>{x}</option>)}</select></label>
          )}
          {event.startsWith("Delay") && <label>Delay (min)<input type="number" value={delay} onChange={(e) => setDelay(e.target.value)} /></label>}
        </div>
        <button className="warn" disabled={busy || arrived}
                onClick={() => go(pos, { event, charger: chosenCharger, queueMinutes: Number(queue), roadSection: section, delayMinutes: Number(delay) })}>
          Make it happen now
        </button>
      </details>
      <label className="check">
        <input type="checkbox" checked={autoUpdate} onChange={(e) => setAutoUpdate(e.target.checked)} />
        After each drive, tell the agent "drive update" so it re-checks the plan
      </label>
    </section>
  );
}
