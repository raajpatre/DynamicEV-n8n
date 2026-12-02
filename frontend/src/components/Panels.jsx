// The main panel changes with the trip's phase, so there is always one obvious next step.
import { useEffect, useState } from "react";
import corridor from "../lib/corridor.json";
import carsData from "../lib/cars.json";
import { hm } from "../lib/narrate.js";

const TOTAL_KM = 352;
const minsBetween = (a, b) => Math.round((Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000);
const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

// ---------------------------------------------------------------- 1. plan
// Specs only drive the hints in this form; the agent looks the car up itself.
const CAR_SPECS = Object.fromEntries(carsData.cars.map((c) => [c.id, c]));
const CARS = [
  { key: "Tata Nexon", label: "Tata Nexon EV", spec: CAR_SPECS.nexon_ev_lr, sub: "Long Range · 44 kWh" },
  { key: "Mahindra BE 6", label: "Mahindra BE 6", spec: CAR_SPECS.mahindra_be6_79, sub: "79 kWh" },
];
const TIMES = [["06:00", "Early morning"], ["13:00", "Afternoon"], ["18:30", "Evening"], ["23:00", "Late night"]];
const rangeKm = (spec, pct) => (spec ? Math.max(0, Math.round(((pct - 15) / 100) * spec.usable_kwh * 1000 / spec.consumption_wh_per_km)) : null);
const fmt12 = (t) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

export function TripForm({ busy, onPlan }) {
  const [car, setCar] = useState(CARS[0].key);
  const [battery, setBattery] = useState(90);
  const [time, setTime] = useState("06:00");
  const [comfort, setComfort] = useState(false);
  const chosen = CARS.find((c) => c.key === car);
  const range = rangeKm(chosen.spec, battery);
  const night = (() => { const h = Number(time.slice(0, 2)); return h >= 17 || h < 4; })();
  const carName = car;
  const submit = (e) => {
    e.preventDefault();
    const [hh, mm] = time.split(":").map(Number);
    const t = `${hh % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${hh < 12 ? "am" : "pm"}`;
    onPlan(`Plan my trip: ${carName}, ${battery}%, leaving 5 Dec ${t}.${comfort ? " I prefer comfortable, well-lit stops." : ""}`);
  };
  const tone = battery >= 60 ? "good" : battery >= 30 ? "ok" : "low";
  return (
    <form className="panel plan-form" onSubmit={submit}>
      <h2>Plan your drive</h2>
      <p className="lead">Bengaluru to Mangaluru, 352 km over the Western Ghats. The agent picks every charging stop and keeps a backup for each.</p>

      <fieldset className="row">
        <legend><span className="n">1</span> Your car</legend>
        <div className="cars">
          {CARS.map((c) => (
            <button type="button" key={c.key} className={`car-card ${car === c.key ? "on" : ""}`} onClick={() => setCar(c.key)} aria-pressed={car === c.key}>
              <span className="ico" aria-hidden="true">🚙</span>
              <span className="nm">{c.label}</span>
              <span className="sb">{c.sub}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="row two">
        <fieldset>
          <legend><span className="n">2</span> Battery right now</legend>
          <div className="battery">
            <div className={`pct ${tone}`}>{battery}<small>%</small></div>
            <div className="range">{range != null ? <>about <b>{range} km</b> before the 15% reserve</> : "range depends on the car"}</div>
          </div>
          <input type="range" min="10" max="100" step="5" value={battery} onChange={(e) => setBattery(Number(e.target.value))}
                 style={{ "--fill": `${((battery - 10) / 90) * 100}%` }} className={`slider ${tone}`} aria-label="Battery percentage" />
          <div className="ticks"><span>10%</span><span>50%</span><span>100%</span></div>
        </fieldset>
        <fieldset>
          <legend><span className="n">3</span> Leaving on 5 Dec at</legend>
          <div className="times">
            {TIMES.map(([t, label]) => (
              <button type="button" key={t} className={time === t ? "on" : ""} onClick={() => setTime(t)}>
                <b>{fmt12(t)}</b><span>{label}</span>
              </button>
            ))}
          </div>
          <label className="custom-time">or pick a time <input type="time" value={time} onChange={(e) => setTime(e.target.value || "06:00")} /></label>
          {night && <div className="hint-night">🌙 You'll arrive at stops after dark, so the agent also scores each stop's night confidence.</div>}
        </fieldset>
      </div>

      <fieldset className="row">
        <legend><span className="n">4</span> What kind of stops?</legend>
        <div className="prefs">
          <button type="button" className={!comfort ? "on" : ""} onClick={() => setComfort(false)} aria-pressed={!comfort}>
            <b>⚡ Fastest</b><span>Fewest minutes on the road</span>
          </button>
          <button type="button" className={comfort ? "on" : ""} onClick={() => setComfort(true)} aria-pressed={comfort}>
            <b>☕ Comfortable</b><span>Lit, staffed, food nearby, even if a little slower</span>
          </button>
        </div>
      </fieldset>

      <div className="submit-bar">
        <div className="summary">
          <b>{chosen.label}</b> · {battery}% · leaving {fmt12(time)} · {comfort ? "comfortable stops" : "fastest"}
          <div className="fine">Charger data in this demo is simulated.</div>
        </div>
        <button className="primary big" disabled={busy}>Plan my trip</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- while the agent works
const STEPS = ["Reading your request", "Looking up your car", "Comparing routes and traffic", "Choosing charging stops and a Plan B",
               "Checking each stop's reliability", "Double-checking the whole plan"];
const DRIVE_STEPS = ["Reading the latest position", "Re-checking every stop ahead", "Looking for a better option if needed"];
export function Working({ kind }) {
  const steps = kind === "drive" ? DRIVE_STEPS : STEPS;
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((k) => Math.min(k + 1, steps.length - 1)), 3500); return () => clearInterval(t); }, [steps.length]);
  return (
    <div className="panel working" aria-live="polite">
      <h2>{kind === "drive" ? "The agent is re-checking your plan" : "The agent is planning your trip"}</h2>
      <ul className="checklist">
        {steps.map((s, i) => (
          <li key={s} className={i < n ? "done" : i === n ? "now" : ""}>{i < n ? "✓" : i === n ? <span className="spin" /> : "·"} {s}</li>
        ))}
      </ul>
      <p className="fine">This uses a free AI model, so it can take 20 to 40 seconds.</p>
    </div>
  );
}

// ---------------------------------------------------------------- stop list (compact)
function Badge({ label, s }) {
  if (!s) return <span className="badge muted">{label}: not checked</span>;
  const tone = s.value >= 70 ? "good" : s.value >= 50 ? "ok" : "bad";
  const word = tone === "good" ? "high" : tone === "ok" ? "medium" : "low";
  return <span className={`badge ${tone}`}>{label} {word} <b>{s.value}</b></span>;
}
export function StopList({ trip }) {
  const [open, setOpen] = useState(null);
  const stops = trip?.plan?.stops || [];
  const done = new Set(trip?.completed || []);
  if (!stops.length) return <div className="stop none">No charging stop needed: you reach Mangaluru above the minimum reserve.</div>;
  return (
    <ol className="stops">
      {stops.map((s, i) => {
        const isDone = done.has(s.charger_id), passed = !isDone && s.km < (trip.position_km || 0);
        return (
          <li key={`${s.charger_id}-${trip.replan_count}`} className={`stop ${isDone ? "done" : ""}`} style={{ animationDelay: `${i * 80}ms` }}>
            <div className="num">{isDone ? "✓" : i + 1}</div>
            <div className="body">
              <div className="name">{s.name} <span className="km">km {s.km}</span>{isDone && <span className="tag ok">charged</span>}{passed && <span className="tag">passed</span>}</div>
              <div className="line">Arrive <b>{hm(s.arrival_time)}</b> with <b>{Math.round(s.arrival_pct)}%</b> · charge to <b>{s.target_pct}%</b> in {s.charge_min} min</div>
              <div className="badges">
                <Badge label="Reliability" s={s.reliability} />
                <Badge label="Night confidence" s={s.night_confidence} />
                {s.plan_b && <span className="badge plain">Backup: {s.plan_b.name.split(" ").slice(0, 2).join(" ")} (km {s.plan_b.km})</span>}
                {(s.reliability || s.night_confidence) && (
                  <button className="link" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>{open === i ? "Hide" : "Why?"}</button>
                )}
              </div>
              {open === i && (
                <div className="why">
                  {s.reliability && <p><b>Reliability {s.reliability.value}/100</b> because {s.reliability.reasons.join("; ")}.</p>}
                  {s.night_confidence && <p><b>Night confidence {s.night_confidence.value}/100</b> because {s.night_confidence.reasons.join("; ")}.</p>}
                  {s.plan_b && <p><b>Backup:</b> if {s.name} fails, {s.plan_b.name} at km {s.plan_b.km} (you'd arrive with {Math.round(s.plan_b.arrival_pct)}%).</p>}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------- 2. your plan
export function Review({ trip, busy, onStart, onRestart }) {
  const p = trip.plan;
  const total = minsBetween(trip.clock, p.arrival_time);
  const n = p.stops.length;
  return (
    <div className="panel review">
      <div className="kicker">Your plan is ready</div>
      <h2>{n === 0 ? "No charging stop needed" : `${n} charging stop${n > 1 ? "s" : ""}`} · arrive {hm(p.arrival_time)} with {Math.round(p.arrival_pct)}%</h2>
      <p className="lead">{trip.car?.name} leaving {hm(trip.clock)} with {Math.round(trip.battery_pct)}% · about {dur(total)} including charging.</p>
      <StopList trip={trip} />
      <div className="actions">
        <button className="primary big" disabled={busy} onClick={onStart}>Start driving</button>
        <button disabled={busy} onClick={onRestart}>Change trip</button>
      </div>
      <p className="fine">While you drive, the agent re-checks the plan and tells you if something changes.</p>
    </div>
  );
}

// ---------------------------------------------------------------- 3. driving
const WHAT_IFS = (next) => [
  next && { label: `${next.name.split(" ")[0]} charger goes offline`, body: { event: "Charger goes offline", charger: next.name } },
  next && { label: `45-min queue at ${next.name.split(" ")[0]}`, body: { event: "Charger has a queue", charger: next.name, queueMinutes: 45 } },
  { label: "Heavy traffic in the ghat", body: { event: "Heavy traffic on a road section", roadSection: "Sakleshpur to Gundya (ghat)" } },
  { label: "Battery drains 30% faster", body: { event: "Consumption up 30% (AC, headwind)" } },
  { label: "45-min delay (accident)", body: { event: "Delay (accident, roadworks)", delayMinutes: 45 } },
].filter(Boolean);

export function Drive({ trip, busy, onDrive }) {
  const pos = trip.position_km || 0;
  const done = new Set(trip.completed || []);
  const next = (trip.plan?.stops || []).find((s) => s.km > pos && !done.has(s.charger_id));
  // Stop at interesting points: before the backup (so Plan B is still possible), then before the stop, then past it.
  const backupKm = next?.plan_b && next.plan_b.km > pos + 5 && next.plan_b.km < next.km ? next.plan_b.km - 10 : null;
  const target = !next ? TOTAL_KM : backupKm ?? (pos < next.km - 15 ? next.km - 15 : next.km + 30);
  const short = next?.name.split(" ")[0];
  const label = !next ? "Drive to Mangaluru" : backupKm ? `Drive on (to km ${backupKm})` : pos < next.km - 15 ? `Drive on to just before ${short}` : `Charge at ${short} and drive on`;
  const left = TOTAL_KM - Math.round(pos);
  return (
    <div className="panel drive">
      <div className="kicker">Driving · {left} km to go</div>
      <h2>{next ? `Next stop: ${next.name}, km ${next.km}` : "No more stops. Mangaluru next"}</h2>
      <p className="lead">{next ? `Planned arrival there ${hm(next.predicted?.arrival_time || next.arrival_time)} with ${Math.round(next.predicted?.arrival_pct ?? next.arrival_pct)}%.` : `Planned arrival ${hm(trip.plan.arrival_time)} with ${Math.round(trip.plan.arrival_pct)}%.`}</p>
      <div className="actions">
        <button className="primary big" disabled={busy} onClick={() => onDrive({ driveToKm: Math.min(target, TOTAL_KM) })}>{label}</button>
        {next && <button disabled={busy} onClick={() => onDrive({ driveToKm: TOTAL_KM })}>Skip to Mangaluru</button>}
      </div>
      <div className="whatif">
        <div className="whatif-head">What if something goes wrong? Try one and watch the agent react:</div>
        <div className="chips">
          {WHAT_IFS(next).map((w) => <button key={w.label} disabled={busy} onClick={() => onDrive({ driveToKm: pos, ...w.body })}>{w.label}</button>)}
        </div>
      </div>
      <details className="more">
        <summary>Show all charging stops</summary>
        <StopList trip={trip} />
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- the agent wants to change the plan
export function Decide({ trip, busy, onAnswer }) {
  const p = trip.pending;
  const cur = trip.plan || {}, next = p.proposal || {};
  const pos = trip.position_km || 0;
  const list = (stops) => (stops || []).filter((s) => s.km >= pos).map((s) => s.name).join(", ") || "no more stops";
  const delta = minsBetween(cur.arrival_time, next.arrival_time);
  return (
    <div className="panel decide-big">
      <div className="kicker warn">The agent needs your OK</div>
      <h2>{p.kind === "plan_b" ? `Switch to ${p.to}?` : "Change the rest of the route?"}</h2>
      <p className="lead"><b>What happened:</b> {p.reason}.</p>
      <div className="compare">
        <div><div className="h">Keep current plan</div><div className="v">{list(cur.stops)}</div><div className="t">Arrive {hm(cur.arrival_time)} with {Math.round(cur.arrival_pct ?? 0)}%</div></div>
        <div className="arrow">→</div>
        <div className="new"><div className="h">Agent suggests</div><div className="v">{list(next.stops)}</div>
          <div className="t">Arrive {hm(next.arrival_time)} with {Math.round(next.arrival_pct ?? 0)}% {delta !== 0 && <span className="delta">({delta > 0 ? "+" : ""}{delta} min)</span>}</div></div>
      </div>
      <div className="actions">
        <button className="primary big" disabled={busy} onClick={() => onAnswer("yes")}>{p.kind === "plan_b" ? "Switch" : "Use the new route"}</button>
        <button disabled={busy} onClick={() => onAnswer("no")}>Keep my plan</button>
      </div>
      <p className="fine">Nothing changes until you choose. Your answer is applied by the workflow itself, not by the AI.</p>
    </div>
  );
}

// ---------------------------------------------------------------- end states
export function Arrived({ trip, onRestart }) {
  const charged = (trip.completed || []).length;
  return (
    <div className="panel arrived">
      <div className="kicker ok">You've arrived</div>
      <h2>Welcome to Mangaluru 🌊</h2>
      <p className="lead">Arrived {hm(trip.clock)} with {Math.round(trip.battery_pct)}% battery · {charged} charging stop{charged === 1 ? "" : "s"} · {trip.replan_count} change{trip.replan_count === 1 ? "" : "s"} handled by the agent.</p>
      <div className="actions"><button className="primary big" onClick={onRestart}>Plan another trip</button></div>
    </div>
  );
}
export function HandedBack({ trip, onRestart }) {
  const p = trip?.plan;
  const pos = Math.round(trip?.position_km || 0);
  const ahead = (p?.stops || []).filter((s) => s.km >= pos && !(trip.completed || []).includes(s.charger_id));
  const problems = (trip?.events || []).filter((e) => e.kind === "charger" && e.value !== "available")
    .map((e) => `${corridor.chargers.find((c) => c.id === e.target)?.name || e.target} ${e.value === "offline" ? "offline" : `queue ${e.wait_min} min`}`);
  return (
    <div className="panel decide-big">
      <div className="kicker warn">Over to you</div>
      <h2>The agent handed the trip back to you</h2>
      <p className="lead">Things kept going wrong and it has used all 5 changes it's allowed to make, so it stopped instead of guessing.
        Here is its last plan; you decide from here.</p>
      {p && (
        <div className="final">
          <div className="final-head">
            <div><div className="h">You are at</div><b>km {pos}</b> · {Math.round(trip.battery_pct)}% · {hm(trip.clock)}</div>
            <div><div className="h">Last plan arrives</div><b>{hm(p.arrival_time)}</b> with {Math.round(p.arrival_pct)}%</div>
            <div><div className="h">Stops still ahead</div><b>{ahead.length || "none"}</b></div>
          </div>
          {problems.length > 0 && <div className="problems">Reported on the road: {problems.join(" · ")}</div>}
          <StopList trip={trip} />
        </div>
      )}
      <div className="actions"><button className="primary big" onClick={onRestart}>Plan a new trip</button></div>
    </div>
  );
}
export function Question({ text, onRestart }) {
  const short = String(text || "").replace(/\*\*/g, "").split(/\n+/).slice(0, 3).join(" ");
  return (
    <div className="panel decide-big">
      <div className="kicker warn">The agent has a question</div>
      <h2>{short.length > 160 ? short.slice(0, 157) + "…" : short || "It needs one more detail"}</h2>
      <p className="lead">It stopped instead of guessing. Type your answer in the chat on the right, or start again with the form.</p>
      <div className="actions"><button onClick={onRestart}>Back to the form</button></div>
    </div>
  );
}
export { corridor };
