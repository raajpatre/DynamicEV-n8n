// The road from Bengaluru to Mangaluru: towns, ghat section, chargers, planned stops, Plan B,
// problems on the road and the car. Everything comes from the trip returned by n8n.
import corridor from "../lib/corridor.json";

const W = 1000, L = 48, R = 952, ROAD_Y = 104;

// Put town labels in up to three rows so neighbours never overlap.
function layoutTowns(towns, x) {
  const rowEnds = [-Infinity, -Infinity, -Infinity];
  return towns.map(([name, km], i) => {
    const w = (name.length + String(km).length + 1) * 7.2;
    const cx = x(km);
    const anchor = i === 0 ? "start" : i === towns.length - 1 ? "end" : "middle";
    const left = anchor === "start" ? cx : anchor === "end" ? cx - w : cx - w / 2;
    let row = rowEnds.findIndex((end) => end + 10 < left);
    if (row < 0) row = rowEnds.indexOf(Math.min(...rowEnds));
    rowEnds[row] = left + w;
    return { name, km, cx, anchor, y: ROAD_Y + 38 + row * 18 };
  });
}

function Legend() {
  const item = (svg, text) => (
    <span className="lg"><svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true">{svg}</svg>{text}</span>
  );
  return (
    <div className="legend">
      {item(<><rect x="5" y="1" width="12" height="16" rx="5" fill="#fff" stroke="var(--asphalt)" strokeWidth="1.5" /><rect x="5.5" y="1.5" width="11" height="6" rx="4" fill="var(--stone)" /></>, "Planned stop")}
      {item(<rect x="5" y="2" width="12" height="14" rx="5" fill="#fff" stroke="var(--asphalt)" strokeDasharray="2 2" />, "Plan B")}
      {item(<rect x="5" y="2" width="12" height="14" rx="5" fill="var(--stone)" opacity=".5" stroke="var(--asphalt)" strokeDasharray="2 2" />, "Proposed change")}
      {item(<circle cx="11" cy="9" r="4" fill="var(--muted)" />, "Other charger")}
      {item(<circle cx="11" cy="9" r="7" fill="var(--stop)" />, "Problem reported")}
      {item(<rect x="1" y="6" width="20" height="7" rx="3.5" fill="var(--sign)" />, "Driven")}
      {item(<rect x="1" y="6" width="20" height="7" rx="3.5" fill="var(--stop)" opacity=".8" />, "Heavy traffic")}
      {item(<rect x="1" y="3" width="20" height="13" fill="url(#lg-ghat)" />, "Ghat (steep)")}
    </div>
  );
}

export default function RouteStrip({ trip }) {
  const routeId = trip?.route_id || "nh75_shiradi";
  const route = corridor.routes.find((r) => r.id === routeId) || corridor.routes[0];
  const total = route.segments[route.segments.length - 1].to_km;
  const x = (km) => L + ((R - L) * Number(km)) / total;
  const chargers = corridor.chargers.filter((c) => routeId in c.route_km).map((c) => ({ ...c, km: c.route_km[routeId] }));
  const stops = trip?.plan?.stops || [];
  const planned = Object.fromEntries(stops.map((s, i) => [s.charger_id, i]));
  const backups = new Set(stops.map((s) => s.plan_b?.charger_id).filter(Boolean));
  const proposed = new Set((trip?.pending?.proposal?.stops || []).map((s) => s.charger_id));
  const done = new Set(trip?.completed || []);
  const status = {}, heavy = new Set();
  for (const e of trip?.events || []) {
    if (e.kind === "charger") status[e.target] = e;
    if (e.kind === "traffic" && e.value === "heavy") heavy.add(e.target);
  }
  const pos = trip?.plan ? Math.min(trip.position_km || 0, total) : null;
  const towns = layoutTowns([[route.segments[0].from, 0], ...route.segments.map((s) => [s.to, s.to_km])], x);
  const arrived = pos != null && pos >= total;

  return (
    <div className="strip">
      <div className="strip-head">
        <span><b>{route.name}</b> · {total} km</span>
        {pos != null && <span className="prog">{arrived ? "Arrived" : `km ${Math.round(pos)} of ${total}`}</span>}
      </div>
      <svg className="road" viewBox={`0 0 ${W} 200`} role="img" aria-label="Route from Bengaluru to Mangaluru with charging stops">
        <defs>
          <pattern id="ghat" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="var(--ghat)" /><line x1="0" y1="0" x2="0" y2="8" stroke="#d8cc9d" strokeWidth="3" />
          </pattern>
        </defs>
        {/* ghat sections */}
        {route.segments.filter((s) => s.terrain_factor < 0.9).map((s) => (
          <g key={s.id}>
            <rect x={x(s.from_km)} y={ROAD_Y - 22} width={x(s.to_km) - x(s.from_km)} height="44" rx="6" fill="url(#ghat)" />
            <text x={(x(s.from_km) + x(s.to_km)) / 2} y={ROAD_Y - 28} textAnchor="middle" className="t-ghat">Shiradi Ghat</text>
          </g>
        ))}
        {/* road */}
        <rect x={L - 8} y={ROAD_Y - 11} width={R - L + 16} height="22" rx="11" fill="var(--asphalt)" />
        {route.segments.filter((s) => heavy.has(s.id)).map((s) => (
          <rect key={s.id} x={x(s.from_km)} y={ROAD_Y - 11} width={x(s.to_km) - x(s.from_km)} height="22" fill="var(--stop)" opacity=".8" />
        ))}
        <rect className="driven" x={L - 8} y={ROAD_Y - 11} height="22" rx="11" fill="var(--sign)"
              style={{ width: `${pos > 0 ? x(pos) - L + 8 : 0}px` }} />
        <line x1={L} y1={ROAD_Y} x2={R} y2={ROAD_Y} stroke="#fff" strokeWidth="2" strokeDasharray="12 10" opacity=".7" />
        {/* towns */}
        {towns.map((t) => (
          <g key={t.name}>
            <line x1={t.cx} y1={ROAD_Y + 11} x2={t.cx} y2={t.y - 13} stroke="var(--line)" />
            <circle cx={t.cx} cy={ROAD_Y + 11} r="2.5" fill="var(--muted)" />
            <text x={t.cx} y={t.y} textAnchor={t.anchor} className="t-town">{t.name} <tspan className="t-muted">{t.km}</tspan></text>
          </g>
        ))}
        {/* chargers */}
        {chargers.map((c) => {
          const cx = x(c.km), ev = status[c.id];
          const st = ev ? ev.value : c.default_status;
          const problem = st === "offline" || st === "occupied";
          let mark;
          if (c.id in planned) {
            const isDone = done.has(c.id);
            mark = (
              <g>
                <text x={cx} y="14" textAnchor="middle" className="t-label">{isDone ? "Charged ✓" : `Stop ${planned[c.id] + 1}`}</text>
                <rect x={cx - 20} y="20" width="40" height="50" rx="16" fill="#fff" stroke="var(--asphalt)" strokeWidth="2" />
                <path d={`M${cx - 19} 36 V35 a15 15 0 0 1 15 -14 h8 a15 15 0 0 1 15 14 V36 Z`} fill={isDone ? "var(--ok)" : "var(--stone)"} />
                <text x={cx} y="53" textAnchor="middle" className="t-kw">{c.power_kw}</text>
                <text x={cx} y="64" textAnchor="middle" className="t-kwu">kW</text>
                <line x1={cx} y1="70" x2={cx} y2={ROAD_Y - 11} stroke="var(--asphalt)" strokeWidth="2" />
              </g>
            );
          } else if (proposed.has(c.id)) {
            mark = (
              <g className="pulse">
                <text x={cx} y="26" textAnchor="middle" className="t-label">Proposed</text>
                <rect x={cx - 15} y="32" width="30" height="38" rx="12" fill="var(--stone)" opacity=".5" stroke="var(--asphalt)" strokeWidth="1.5" strokeDasharray="4 3" />
                <line x1={cx} y1="70" x2={cx} y2={ROAD_Y - 11} stroke="var(--asphalt)" strokeDasharray="3 3" />
              </g>
            );
          } else if (backups.has(c.id)) {
            mark = (
              <g>
                <text x={cx} y="34" textAnchor="middle" className="t-small">Plan B</text>
                <rect x={cx - 12} y="40" width="24" height="30" rx="10" fill="#fff" stroke="var(--asphalt)" strokeWidth="1.5" strokeDasharray="4 3" />
                <line x1={cx} y1="70" x2={cx} y2={ROAD_Y - 11} stroke="var(--muted)" strokeDasharray="3 3" />
              </g>
            );
          } else mark = <circle cx={cx} cy={ROAD_Y - 22} r="4.5" fill="var(--muted)" />;
          return (
            <g key={`${c.id}-${c.id in planned ? "p" : proposed.has(c.id) ? "x" : backups.has(c.id) ? "b" : "o"}`} className="mark">
              <title>{`${c.name} (km ${c.km}, ${c.power_kw} kW)${ev ? `: ${ev.value}` : ""}`}</title>
              {mark}
              {problem && (
                <g className="pop">
                  <circle cx={cx + 22} cy="24" r="9" fill={st === "offline" ? "var(--stop)" : "var(--alert)"} />
                  <text x={cx + 22} y="28" textAnchor="middle" className="t-bang">!</text>
                  <rect x={cx + 33} y="16" width={st === "offline" ? 50 : 80} height="16" rx="8" fill={st === "offline" ? "var(--stop)" : "var(--alert)"} />
                  <text x={cx + 33 + (st === "offline" ? 25 : 40)} y="28" textAnchor="middle" className="t-pill">
                    {st === "offline" ? "offline" : `queue ${ev.wait_min} min`}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        {/* destination flag */}
        <g>
          <line x1={R + 2} y1={ROAD_Y - 11} x2={R + 2} y2={ROAD_Y - 40} stroke="var(--asphalt)" strokeWidth="2" />
          <path d={`M${R + 2} ${ROAD_Y - 40} h18 l-5 6 l5 6 h-18 Z`} fill={arrived ? "var(--ok)" : "var(--asphalt)"} />
        </g>
        {/* car */}
        {pos != null && (
          <g className="car" style={{ transform: `translateX(${x(pos)}px)` }}>
            <circle cx="0" cy={ROAD_Y} r="17" fill="#fff" stroke="var(--sign)" strokeWidth="3" />
            <text x="0" y={ROAD_Y + 6} textAnchor="middle" fontSize="17">🚗</text>
          </g>
        )}
      </svg>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <defs>
          <pattern id="lg-ghat" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--ghat)" /><line x1="0" y1="0" x2="0" y2="6" stroke="#d8cc9d" strokeWidth="2.5" />
          </pattern>
        </defs>
      </svg>
      <Legend />
    </div>
  );
}
